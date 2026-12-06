"""Provider interface: one class per (network, service). Add new networks by
registering another subclass. Only a MOCK provider ships here, so the
pipeline can be developed and tested end to end."""
import random, re
from abc import ABC, abstractmethod

class Provider(ABC):
    @abstractmethod
    def validate(self, link: str) -> tuple[bool, str | None]: ...
    @abstractmethod
    def start_count(self, link: str) -> int: ...
    @abstractmethod
    def step(self, order) -> int:
        """Run one tick of work; return how many units were delivered this tick.
        Raise LinkExpired if the target disappears mid-order."""

class LinkExpired(Exception): pass

class MockInstagramFollowers(Provider):
    PATTERN = re.compile(r"^https?://(www\.)?instagram\.com/[A-Za-z0-9._]{1,30}/?(\?.*)?$")
    def validate(self, link):
        return (True, None) if self.PATTERN.match(link) else (False, "Invalid Instagram profile link")
    def start_count(self, link): return random.randint(100, 5000)
    def step(self, order): return min(random.randint(1, 5), order.remains)

class MockInstagramLikes(Provider):
    PATTERN = re.compile(r"^https?://(www\.)?instagram\.com/[A-Za-z0-9._]{1,30}/?(\?.*)?$")
    def validate(self, link):
        return (True, None) if self.PATTERN.match(link) else (False, "Invalid Instagram profile link")
    def start_count(self, link): return random.randint(100, 5000)
    def step(self, order): return min(random.randint(1, 5), order.remains)

class MockInstagramViews(Provider):
    PATTERN = re.compile(r"^https?://(www\.)?instagram\.com/[A-Za-z0-9._]{1,30}/?(\?.*)?$")
    def validate(self, link):
        return (True, None) if self.PATTERN.match(link) else (False, "Invalid Instagram profile link")
    def start_count(self, link): return random.randint(100, 5000)
    def step(self, order): return min(random.randint(1, 5), order.remains)   

class MockInstagramComments(Provider):
    PATTERN = re.compile(r"^https?://(www\.)?instagram\.com/[A-Za-z0-9._]{1,30}/?(\?.*)?$")
    def validate(self, link):
        return (True, None) if self.PATTERN.match(link) else (False, "Invalid Instagram profile link")
    def start_count(self, link): return random.randint(100, 5000)
    def step(self, order): return min(random.randint(1, 5), order.remains)  

class MockFacebookFollowers(Provider):
    PATTERN = re.compile(r"^https?://(www\.)?instagram\.com/[A-Za-z0-9._]{1,30}/?(\?.*)?$")
    def validate(self, link):
        return (True, None) if self.PATTERN.match(link) else (False, "Invalid Instagram profile link")
    def start_count(self, link): return random.randint(100, 5000)
    def step(self, order): return min(random.randint(1, 5), order.remains)  


# ---- Catalog: every service has a fixed ID. The panel sends this ID with each order. ----
NETWORKS = [{"key": "instagram", "name": "Instagram"},
            {"key": "facebook", "name": "Facebook"},
            {"key": "youtube", "name": "YouTube"}]

SERVICES = {
    "0001": {"network": "instagram", "name": "Followers", "provider": MockInstagramFollowers()},
    "0002": {"network": "instagram", "name": "Likes", "provider": MockInstagramLikes()},
    "0003": {"network": "instagram", "name": "Views", "provider": MockInstagramViews()},
    "0004": {"network": "instagram", "name": "Comments", "provider": MockInstagramComments()},
    "1001": {"network": "facebook", "name": "Followers", "provider": MockFacebookFollowers()},
    "1002": {"network": "facebook", "name": "Likes", "provider": MockInstagramLikes()},
    "1003": {"network": "facebook", "name": "Views", "provider": MockInstagramViews()},
    "1004": {"network": "facebook", "name": "Comments", "provider": MockInstagramComments()},
    "2001": {"network": "youtube", "name": "Followers", "provider": MockFacebookFollowers()},
    "2002": {"network": "youtube", "name": "Likes", "provider": MockInstagramLikes()},
    "2003": {"network": "youtube", "name": "Views", "provider": MockInstagramViews()},
    "2004": {"network": "youtube", "name": "Comments", "provider": MockInstagramComments()}
}

def get_provider(service_id: str) -> Provider:
    return SERVICES[service_id]["provider"]
