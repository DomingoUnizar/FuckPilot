"""Standard-library client for the FuckPilot Adapter Protocol v1."""

from .client import ADAPTER_PROTOCOL, FeedbackLoop, FuckPilotClient, FuckPilotError, create_client

__version__ = "0.1.0"

__all__ = [
    "ADAPTER_PROTOCOL",
    "FeedbackLoop",
    "FuckPilotClient",
    "FuckPilotError",
    "create_client",
    "__version__",
]
