"""Tests for the BriefReady deterministic engine and API endpoints."""
from __future__ import annotations

import copy
from datetime import date

import pytest
from fastapi.testclient import TestClient

from app.main import app, rate_limiter
from app.briefready import (
    PackValidationError,
    analyze_scope,
    assess_timeline_realism,
    check_scope_change,
    load_default_pack,
    parse_requested_timeline,
    resolve_pack,
)

client = TestClient(app)


@pytest.fixture(autouse=True)
def reset_rate_limiter():
    rate_limiter.request_counts.clear()
    yield
    rate_limiter.request_counts.clear()


@pytest.fixture(scope="module")
def pack():
    return load_default_pack()


def approved_v1() -> dict:
    return {
        "version": 1,
        "project_type": "ecommerce",
        "client_name": "Priya",
        "project_name": "Priya Threads",
        "brief_text": (
            "Storefront with UPI payments via Razorpay, product catalog and "
            "categories, GST invoices, refund policy and order emails."
        ),
        "confirmed_items": [
            {
                "id": "upi_payments",
                "label": "UPI and online payments",
                "effort_item": "payments_upi",
                "quote": "UPI payments via Razorpay",
            },
            {
                "id": "payment_gateway",
                "label": "Payment gateway",
                "effort_item": "payments_upi",
                "quote": "Razorpay",
            },
            {
                "id": "catalog_structure",
                "label": "Product catalog and categories",
                "effort_item": "catalog",
                "quote": "product catalog and categories",
            },
            {
                "id": "gst_invoice",
                "label": "GST invoice and tax details",
                "effort_item": "gst_invoice",
                "quote": "GST invoices",
            },
            {
                "id": "refund_policy",
                "label": "Refund and return policy",
                "effort_item": "refund_policy",
                "quote": "refund policy",
            },
            {
                "id": "order_emails",
                "label": "Order emails and notifications",
                "effort_item": "order_emails",
                "quote": "order emails",
            },
        ],
        "scope_lines": [
            "UPI and online payments: UPI payments via Razorpay",
            "Product catalog and categories: product catalog and categories",
            "GST invoice and tax details: GST invoices",
            "Refund and return policy: refund policy",
            "Order emails and notifications: order emails",
        ],
    }


class TestRulebookPack:
    def test_pack_has_three_rulebooks_and_effort_table(self, pack):
        assert set(pack["rulebooks"]) == {
            "ecommerce",
            "landing_page",
            "mobile_app",
        }
        assert pack["currency"] == "INR"
        assert pack["effort_table"]["currency_symbol"] == "₹"
        for key in ("ecommerce", "landing_page", "mobile_app"):
            assert key in pack["effort_table"]["baselines"]
            assert len(pack["rulebooks"][key]["items"]) >= 10

    def test_ecommerce_upi_checkout_rules(self, pack):
        items = {item["id"]: item for item in pack["rulebooks"]["ecommerce"]["items"]}
        for rule_id in (
            "upi_payments",
            "payment_gateway",
            "refund_policy",
            "gst_invoice",
            "failed_payment",
            "order_emails",
        ):
            assert rule_id in items
            assert items[rule_id]["effort_item"] in pack["effort_table"]["items"]
        assert "razorpay" in items["payment_gateway"]["keywords"]
        assert "refund" in items["refund_policy"]["keywords"]
        assert "gst" in items["gst_invoice"]["keywords"]
        assert "failed payment" in items["failed_payment"]["keywords"]
        assert "order confirmation" in items["order_emails"]["keywords"]

    def test_ecommerce_catalog_rules(self, pack):
        items = {item["id"]: item for item in pack["rulebooks"]["ecommerce"]["items"]}
        assert "product_count" in items
        assert items["product_count"].get("patterns")
        assert "catalog_structure" in items
        assert "stock_owner" in items
        assert "stock owner" in items["stock_owner"]["keywords"]

    def test_vague_triggers_include_required_words(self, pack):
        words = {trigger["word"] for trigger in pack["vague_triggers"]}
        assert {"modern", "simple", "fast", "clean"}.issubset(words)

    def test_all_rule_questions_end_with_question_mark(self, pack):
        for book in pack["rulebooks"].values():
            for item in book["items"]:
                assert item["question"].strip().endswith("?")
        for trigger in pack["vague_triggers"]:
            assert trigger["question"].strip().endswith("?")

    def test_custom_pack_validation(self, pack):
        invalid = copy.deepcopy(pack)
        del invalid["rulebooks"]["mobile_app"]
        with pytest.raises(PackValidationError):
            resolve_pack(invalid)

        invalid = copy.deepcopy(pack)
        invalid["scope_check"]["change_items"][0]["effort_item"] = "missing"
        with pytest.raises(PackValidationError):
            resolve_pack(invalid)


class TestScopeReviewEngine:
    def test_confirmed_and_missing_points_are_quote_grounded(self, pack):
        text = (
            "We need an online store with UPI payments via Razorpay, "
            "GST invoices and a refund policy."
        )
        result = analyze_scope(text, "ecommerce")
        assert result["counts"]["confirmed"] >= 4
        assert result["counts"]["missing"] >= 1
        for point in result["points"]:
            assert point["status"] in {"Confirmed", "Unclear", "Missing"}
            if point["status"] == "Missing":
                assert point["quote"] is None
            else:
                assert point["quote"]
                assert point["quote"] in text
        for detail in result["vague_details"]:
            assert detail["quote"] is None or detail["quote"] in text
        assert 0 <= result["risk_score"] <= 100
        assert result["risk_band"] in {"Low", "Moderate", "High"}
        assert len(result["questions"]) <= 12
        for question in result["questions"]:
            assert question.endswith("?")

    def test_vague_brief_scores_higher_than_detailed_brief(self, pack):
        vague = analyze_scope(
            "Build a modern website quickly. Make it clean, simple and fast.",
            "landing_page",
        )
        detailed = analyze_scope(
            "Single landing page to promote our Diwali offer and collect "
            "enquiries via a lead form. Sections: hero, benefits, testimonials "
            "and FAQ. We will provide copy, images, logo files and testimonials. "
            "Design references: brand colours and existing logo. Include SEO, "
            "Google Analytics and Meta pixel tracking. We own domain, hosting "
            "and deployment access. Launch by 15 December, budget INR 60,000. "
            "Acceptance: we review and sign off on UAT.",
            "landing_page",
        )
        assert vague["risk_score"] > detailed["risk_score"]
        assert {"modern", "quickly", "clean", "simple", "fast"}.issubset(
            set(vague["vague"])
        )
        assert vague["risk_band"] == "High"
        assert detailed["risk_band"] in {"Low", "Moderate"}
        assert detailed["counts"]["confirmed"] > vague["counts"]["confirmed"]

    def test_vague_word_near_subjective_design_becomes_unclear(self, pack):
        result = analyze_scope(
            "We need a modern design with a clean logo and UPI payments for our store.",
            "ecommerce",
        )
        design = next(
            point
            for point in result["points"]
            if point["rule_id"] == "design_direction"
        )
        assert design["status"] == "Unclear"
        assert design["quote"] in (
            "We need a modern design with a clean logo and UPI payments for our store."
        )
        upi = next(
            point
            for point in result["points"]
            if point["rule_id"] == "upi_payments"
        )
        assert upi["status"] == "Confirmed"

    def test_risk_score_stays_within_bounds_with_everything_missing(self, pack):
        result = analyze_scope("hello there", "mobile_app")
        assert 0 <= result["risk_score"] <= 100
        assert result["counts"]["missing"] == result["counts"]["total"]
        assert result["counts"]["total"] == len(pack["rulebooks"]["mobile_app"]["items"])

    def test_estimate_uses_effort_table_and_deduplicates_effort_items(self, pack):
        text = (
            "Online store with UPI payments via Razorpay, product catalog and "
            "categories, product photos and a launch deadline."
        )
        result = analyze_scope(text, "ecommerce")
        estimate = result["estimate"]
        table = pack["effort_table"]
        line_keys = [line["key"] for line in estimate["lines"]]
        assert len(line_keys) == len(set(line_keys))
        assert line_keys[0] == "ecommerce"
        # Both upi_payments and payment_gateway map to payments_upi.
        assert line_keys.count("payments_upi") <= 1
        assert estimate["totals"]["hours"] == sum(
            line["hours"] for line in estimate["lines"]
        )
        assert estimate["totals"]["days"] == sum(
            line["days"] for line in estimate["lines"]
        )
        assert estimate["totals"]["inr_min"] == sum(
            line["inr_min"] for line in estimate["lines"]
        )
        assert estimate["totals"]["inr_max"] == sum(
            line["inr_max"] for line in estimate["lines"]
        )
        baseline = table["baselines"]["ecommerce"]
        assert estimate["totals"]["inr_min"] >= baseline["inr_min"]
        assert estimate["totals"]["inr_max"] >= baseline["inr_max"]
        assert estimate["currency"] == "INR"
        assert "Indicative" in estimate["disclaimer"]


class TestTimelineRealism:
    @pytest.mark.parametrize(
        ("text", "expected_days"),
        [
            ("Launch within 2 weeks.", 14),
            ("We need it in 10 days.", 10),
            ("Go live in 1 month.", 30),
            ("Deliver in a 3-week sprint.", 21),
            ("Launch next week please.", 7),
            ("This is urgent, launch ASAP.", 3),
        ],
    )
    def test_parse_common_durations(self, text, expected_days):
        parsed = parse_requested_timeline(text, today=date(2026, 1, 5))
        assert parsed is not None
        assert parsed["days"] == expected_days

    def test_parse_weekday(self):
        parsed = parse_requested_timeline("Can we launch by Friday?", today=date(2026, 1, 5))
        assert parsed is not None
        assert parsed["days"] == 4

    def test_no_deadline_returns_none(self):
        assert parse_requested_timeline("Build a modern store with UPI.") is None

    def test_realism_states(self):
        unknown = assess_timeline_realism(20, None)
        assert unknown["status"] == "unknown"

        comfortable = assess_timeline_realism(20, {"label": "4 weeks", "days": 28})
        assert comfortable["status"] == "comfortable"

        tight = assess_timeline_realism(20, {"label": "20 days", "days": 20})
        assert tight["status"] == "tight"

        unrealistic = assess_timeline_realism(20, {"label": "1 week", "days": 7})
        assert unrealistic["status"] == "unrealistic"
        assert unrealistic["shortfall_days"] == 13
        assert "13 day" in unrealistic["message"]

    def test_analysis_timeline_uses_manual_override(self, pack):
        result = analyze_scope(
            "Ecommerce store with UPI payments, catalog, GST invoices and "
            "refund policy.",
            "ecommerce",
            timeline_days=90,
        )
        assert result["timeline_realism"]["requested_days"] == 90
        assert result["timeline_realism"]["requested_label"].endswith("(manual target)")
        assert result["timeline_realism"]["status"] in {"comfortable", "tight"}
        assert result["risk_breakdown"]["timeline_component"] == 0 or (
            result["timeline_realism"]["status"] == "tight"
        )


class TestScopeCheck:
    def test_in_scope_change_passes(self):
        result = check_scope_change(
            "Can you also enable PhonePe UPI at checkout?",
            approved_v1(),
            project_type="ecommerce",
        )
        assert result["classification"] == "in_scope"
        assert result["extra_hours"] == 0
        assert result["extra_days"] == 0
        assert result["extra_inr_min"] == 0
        assert result["extra_inr_max"] == 0
        assert "UPI" in result["matching_brief_line"]
        assert result["quote"] in "Can you also enable PhonePe UPI at checkout?"
        assert "no extra" in result["reply"]["whatsapp"].lower() or (
            "already included" in result["reply"]["whatsapp"].lower()
        )
        assert result["reply"]["email_subject"].startswith("Re:")
        assert "Priya" in result["reply"]["email"]

    def test_out_of_scope_blog_creep(self):
        change = "Can we also add a blog section to the store?"
        result = check_scope_change(change, approved_v1(), project_type="ecommerce")
        assert result["classification"] == "out_of_scope"
        assert result["extra_hours"] == 20
        assert result["extra_days"] == 3
        assert result["extra_inr_min"] == 22000
        assert result["extra_inr_max"] == 48000
        assert result["estimate_delta"]["direction"] == "add"
        assert result["matching_brief_line"] == (
            "Not in approved v1 scope: Blog / CMS module."
        )
        assert result["quote"] in change
        assert "22,000" in result["reply"]["whatsapp"]
        assert "48,000" in result["reply"]["email"]
        assert "outside the approved v1" in result["reply"]["email"].lower()
        assert "change request" in result["reply"]["whatsapp"].lower()

    def test_out_of_scope_multiple_items_aggregate_effort(self):
        change = "Please add user login and push notifications as well."
        result = check_scope_change(change, approved_v1(), project_type="ecommerce")
        assert result["classification"] == "out_of_scope"
        assert {item["id"] for item in result["matched_items"]} == {
            "auth",
            "push_notifications",
        }
        assert result["extra_hours"] == 42
        assert result["extra_days"] == 7
        assert result["extra_inr_min"] == 44000
        assert result["extra_inr_max"] == 102000
        assert result["estimate_delta"]["direction"] == "add"

    def test_unclear_tentative_request(self):
        change = "Maybe we can improve the homepage with a few tweaks?"
        result = check_scope_change(change, approved_v1(), project_type="ecommerce")
        assert result["classification"] == "unclear"
        assert result["extra_hours"] == 0
        assert result["extra_inr_min"] == 0
        assert result["matching_brief_line"].startswith("No matching line")
        assert result["quote"] in change
        assert "clarif" in result["reply"]["whatsapp"].lower()
        assert "clarification" in result["reply"]["email_subject"].lower()

    def test_out_of_scope_marker_without_known_item_is_out(self):
        result = check_scope_change(
            "The analytics dashboard is not included in the current agreement.",
            approved_v1(),
            project_type="ecommerce",
        )
        assert result["classification"] == "out_of_scope"

    def test_removal_of_approved_item_has_negative_delta(self):
        result = check_scope_change(
            "Actually, remove the GST invoice requirement.",
            approved_v1(),
            project_type="ecommerce",
        )
        assert result["classification"] == "out_of_scope"
        assert result["estimate_delta"]["direction"] == "remove"
        assert result["extra_hours"] == -14
        assert result["extra_inr_min"] == -30000
        assert result["extra_inr_max"] == -14000
        assert "reduce" in result["reply"]["whatsapp"].lower()
        assert "GST" in result["matching_brief_line"]

    def test_removal_of_unapproved_item_is_in_scope(self):
        result = check_scope_change(
            "We don't need a blog or push notifications.",
            approved_v1(),
            project_type="ecommerce",
        )
        assert result["classification"] == "in_scope"

    def test_without_extra_cost_is_not_treated_as_removal(self):
        result = check_scope_change(
            "Without extra cost, can you make the checkout better?",
            approved_v1(),
            project_type="ecommerce",
        )
        assert result["classification"] == "unclear"

    def test_scope_lines_only_snapshot_works(self):
        scope = {
            "version": 1,
            "project_type": "landing_page",
            "scope_lines": [
                "Call to action and lead form: enquiry form",
                "Offer and conversion goal: promote Diwali offer",
            ],
            "estimate": {"totals": {"hours": 40, "days": 6}},
        }
        in_scope = check_scope_change(
            "Can we update the enquiry form button text?",
            scope,
            project_type="landing_page",
        )
        assert in_scope["classification"] == "in_scope"
        out_scope = check_scope_change(
            "Can we also add a booking system with appointments?",
            scope,
            project_type="landing_page",
        )
        assert out_scope["classification"] == "out_of_scope"
        assert out_scope["extra_hours"] == 48

    def test_empty_snapshot_and_unknown_request_is_unclear(self):
        result = check_scope_change(
            "Can you make it nicer?",
            {},
            project_type="mobile_app",
        )
        assert result["classification"] == "unclear"
        assert result["extra_hours"] == 0


class TestBriefReadyAPI:
    def test_rulebooks_endpoint(self):
        response = client.get("/api/rulebooks")
        assert response.status_code == 200
        data = response.json()
        assert set(data["rulebooks"]) == {"ecommerce", "landing_page", "mobile_app"}
        assert data["effort_table"]["currency"] == "INR"
        assert len(data["vague_triggers"]) >= 4

    def test_scope_review_endpoint(self):
        text = (
            "Need a landing page with a lead form and SEO. Launch in 2 weeks. "
            "We will share copy and images."
        )
        response = client.post(
            "/api/scope-review",
            json={"text": text, "project_type": "landing_page"},
        )
        assert response.status_code == 200
        data = response.json()
        assert data["project_type"] == "landing_page"
        assert data["counts"]["confirmed"] >= 2
        assert 0 <= data["risk_score"] <= 100
        assert data["estimate"]["totals"]["inr_min"] > 0
        assert data["timeline_realism"]["requested_days"] == 14
        for point in data["points"]:
            if point["quote"] is not None:
                assert point["quote"] in text

    def test_scope_review_accepts_custom_pack_and_manual_timeline(self):
        pack = load_default_pack()
        custom = copy.deepcopy(pack)
        custom["rulebooks"]["landing_page"]["items"][0]["keywords"].append("diwali")
        custom["rulebooks"]["landing_page"]["items"][0]["label"] = "Diwali offer goal"
        response = client.post(
            "/api/scope-review",
            json={
                "text": "Diwali campaign page",
                "project_type": "landing_page",
                "pack": custom,
                "timeline_days": 45,
            },
        )
        assert response.status_code == 200
        data = response.json()
        first = next(
            point
            for point in data["points"]
            if point["rule_id"] == custom["rulebooks"]["landing_page"]["items"][0]["id"]
        )
        assert first["label"] == "Diwali offer goal"
        assert first["status"] == "Confirmed"
        assert data["timeline_realism"]["requested_days"] == 45

    @pytest.mark.parametrize(
        "body",
        [
            {},
            {"text": "", "project_type": "ecommerce"},
            {"text": "   ", "project_type": "ecommerce"},
            {"text": "hello", "project_type": "unknown"},
            {"text": "x" * 8001, "project_type": "ecommerce"},
            {"text": "hello", "project_type": "ecommerce", "extra": True},
        ],
    )
    def test_scope_review_validation(self, body):
        response = client.post("/api/scope-review", json=body)
        assert response.status_code == 422

    def test_scope_review_invalid_pack_returns_422(self):
        response = client.post(
            "/api/scope-review",
            json={
                "text": "hello",
                "project_type": "ecommerce",
                "pack": {"rulebooks": {}},
            },
        )
        assert response.status_code == 422
        assert "detail" in response.json()

    def test_scope_check_endpoint_three_classifications(self):
        payload_cases = {
            "in_scope": "Can you also enable PhonePe UPI at checkout?",
            "out_of_scope": "Can we also add a blog section to the store?",
            "unclear": "Maybe we can improve the homepage with a few tweaks?",
        }
        results = {}
        for expected, change in payload_cases.items():
            response = client.post(
                "/api/scope-check",
                json={
                    "project_type": "ecommerce",
                    "approved_scope": approved_v1(),
                    "change_request": change,
                },
            )
            assert response.status_code == 200
            results[expected] = response.json()
            assert results[expected]["classification"] == expected
            assert results[expected]["matching_brief_line"]
            assert results[expected]["reply"]["whatsapp"]
            assert results[expected]["reply"]["email"]
            assert results[expected]["quote"] in change
        assert results["out_of_scope"]["extra_hours"] == 20
        assert results["out_of_scope"]["extra_inr_max"] == 48000
        assert results["in_scope"]["extra_hours"] == 0
        assert results["unclear"]["extra_hours"] == 0

    def test_scope_check_uses_request_project_type(self):
        scope = {**approved_v1(), "project_type": "landing_page"}
        response = client.post(
            "/api/scope-check",
            json={
                "project_type": "ecommerce",
                "approved_scope": scope,
                "change_request": "Please add GST invoices",
            },
        )
        assert response.status_code == 200
        assert response.json()["project_type"] == "ecommerce"
        assert response.json()["classification"] == "in_scope"

    @pytest.mark.parametrize(
        "body",
        [
            {"approved_scope": {}, "change_request": "hi"},
            {"project_type": "ecommerce", "approved_scope": {}, "change_request": "   "},
            {"project_type": "ecommerce", "approved_scope": {}, "change_request": "hi", "extra": 1},
            {"project_type": "unknown", "approved_scope": {}, "change_request": "hi"},
        ],
    )
    def test_scope_check_validation(self, body):
        response = client.post("/api/scope-check", json=body)
        assert response.status_code == 422

    def test_health_and_status_still_work(self):
        assert client.get("/health").status_code == 200
        status = client.get("/api/status")
        assert status.status_code == 200
        assert status.json()["mode"] in {"Local demo", "Groq"}
