"""Use the checked-out Python SDK. JSON travels only over the parent's private pipes."""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "sdk" / "python"))
from fuckpilot_agent import FuckPilotClient


def main(request):
    with FuckPilotClient(**request["options"]) as sdk:
        action = request["action"]
        if action == "submit":
            return sdk.submit_turn(request["payload"])
        if action == "poll":
            return sdk.poll_feedback()
        if action == "ack":
            return sdk.acknowledge(request["payload"], delivered=True, via="python-codex")
        if action == "stop":
            return sdk.stop_session()
        raise ValueError("unsupported operation")


if __name__ == "__main__":
    print(json.dumps(main(json.load(sys.stdin))))
