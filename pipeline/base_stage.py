from abc import ABC, abstractmethod
from time import perf_counter


class PipelineStage(ABC):
    def __init__(self, name):
        self.name = name

    @abstractmethod
    def execute(self, context):
        raise NotImplementedError

    def run(self, context):
        started = perf_counter()
        try:
            result = self.execute(context)
            status = "Completed"
            error_messages = ""
            if hasattr(result, "get") and result.get("skipped"):
                status = "Skipped"
                error_messages = str(result["skipped"])
            elif hasattr(result, "get") and result.get("errors"):
                error_messages = "; ".join(result["errors"])
            return {
                "detail": context.pop("detail", ""),
                "stage_name": self.name,
                "status": status,
                "records_received": context.get("received", 0),
                "records_processed": context.get("processed", 0),
                "error_count": context.get("errors", 0),
                "duration_ms": int((perf_counter() - started) * 1000),
                "error_messages": error_messages,
            }
        except Exception as error:
            context["errors"] = context.get("errors", 0) + 1
            return {
                "detail": context.pop("detail", ""),
                "stage_name": self.name,
                "status": "Failed",
                "records_received": context.get("received", 0),
                "records_processed": context.get("processed", 0),
                "error_count": context.get("errors", 0),
                "duration_ms": int((perf_counter() - started) * 1000),
                "error_messages": str(error),
            }
