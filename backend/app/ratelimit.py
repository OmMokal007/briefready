"""Rate limiting implementation for brief API.

Implements token bucket algorithm with sliding window for IP-based rate limiting.
Config: 10 requests per minute per IP address.
"""
import time
from collections import defaultdict
from typing import Dict, Tuple
from config import RATE_LIMIT_REQUESTS, RATE_LIMIT_WINDOW


class RateLimiter:
    """IP-based rate limiter using token bucket with sliding window.
    
    Attributes:
        request_counts: Dict storing timestamped requests per IP
        max_requests: Maximum requests allowed in the window
        window_seconds: Time window in seconds
    """
    
    def __init__(self, max_requests: int, window_seconds: int):
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self.request_counts: Dict[str, list] = defaultdict(list)
    
    def is_allowed(self, client_ip: str) -> Tuple[bool, float]:
        """Check if a request from an IP is allowed.
        
        Args:
            client_ip: The client's IP address
            
        Returns:
            Tuple of (is_allowed, time_remaining_seconds)
            time_remaining shows how long until the next token is available
        """
        now = time.time()
        window_start = now - self.window_seconds
        
        # Remove requests outside the current window
        self.request_counts[client_ip] = [
            ts for ts in self.request_counts[client_ip]
            if ts > window_start
        ]
        
        # Check if we're over the limit
        if len(self.request_counts[client_ip]) >= self.max_requests:
            oldest_request = min(self.request_counts[client_ip])
            time_remaining = (oldest_request + self.window_seconds) - now
            return False, max(0, time_remaining)
        
        # Add this request and allow it
        self.request_counts[client_ip].append(now)
        return True, 0.0
    
    def get_remaining(self, client_ip: str) -> int:
        """Get remaining requests for an IP in the current window."""
        now = time.time()
        window_start = now - self.window_seconds
        return max(
            0,
            self.max_requests - len([
                ts for ts in self.request_counts[client_ip]
                if ts > window_start
            ])
        )
