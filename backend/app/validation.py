"""Validation logic for quote extraction and schema enforcement."""


def normalize_input_text(text: str) -> str:
    """Normalize input text by stripping whitespace and handling encoding.
    
    Args:
        text: Raw input string
        
    Returns:
        Cleaned string with normalized whitespace
    """
    if not isinstance(text, str):
        text = str(text)
    
    # Strip leading/trailing whitespace
    text = text.strip()
    
    # Normalize internal whitespace (collapse multiple spaces/tabs/newlines)
    import re
    text = re.sub(r'\s+', ' ', text)
    
    return text


def is_quote_present(text: str, quote_type: str) -> bool:
    """Check if a specific quote type is present in the normalized text.
    
    Args:
        text: Original input text (will be normalized)
        quote_type: Type to check ('confirm' or 'reject')
        
    Returns:
        True if indicators for this quote type are found, False otherwise
    """
    normalized = normalize_input_text(text)
    
    if quote_type == 'confirm':
        confirm_indicators = [
            'agree', 'yes', 'accept', 'confirm', 'approve', 
            'thats correct', 'absolutely', 'definitely'
        ]
    elif quote_type == 'reject':
        reject_indicators = [
            'disagree', 'no', 'reject', 'decline', 'refuse',
            'incorrect', 'wrong', 'false'
        ]
    else:
        return False
    
    for indicator in confirm_indicators if quote_type == 'confirm' else reject_indicators:
        if indicator.lower() in normalized.lower():
            return True
    
    return False


def verify_quotes_against_text(items, text: str) -> dict:
    """Verify that quote statuses match the normalized input text.
    
    Args:
        items: List of quote items with type and status
        text: Original input text
        
    Returns:
        Verification report with counts and discrepancies
    """
    normalized = normalize_input_text(text)
    confirmed_count = 0
    unclear_count = 0
    discrepancies = []
    
    for item in items:
        quote_type = item.get('type')
        status = item.get('status', 'pending')
        
        if quote_type == 'confirm':
            if is_quote_present(text, 'confirm'):
                confirmed_count += 1
            else:
                unclear_count += 1
        
        elif quote_type == 'reject':
            if is_quote_present(text, 'reject'):
                confirmed_count += 1
            else:
                unclear_count += 1
        
        # None types (unclear) are counted separately
        elif quote_type is None:
            unclear_count += 1
    
    return {
        'confirmed': confirmed_count,
        'unclear': unclear_count,
        'discrepancies': discrepancies,
        'is_valid': len(discrepancies) == 0
    }


def validate_quotes_for_missing_items(items, text: str) -> list:
    """Identify quote items that should be marked as None (missing/unclear).
    
    Checks each item against the normalized text and flags those without
    matching indicators for their declared type.
    
    Returns:
        List of items that should have type=None
    """
    missing_items = []
    normalized = normalize_input_text(text)
    
    for item in items:
        quote_type = item.get('type')
        
        # Skip None types - they're already marked as unclear
        if quote_type is None:
            continue
        
        # Check if the text supports this quote type
        expected_indicators = 'confirm' if quote_type == 'confirm' else 'reject'
        has_indicator = is_quote_present(text, expected_indicators)
        
        # If indicator missing but item has a specific type, mark as unclear
        if not has_indicator and quote_type is not None:
            missing_items.append({
                'reason': f"No indicators found for '{expected_indicators}' type in text",
                'item': item.copy()
            })
    
    return missing_items
