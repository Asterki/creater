import asyncio
import threading
from dataclasses import dataclass


@dataclass(frozen=True)
class Event:
    name: str
    data: dict[str, str]


class EventHub:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._subscribers: set[tuple[asyncio.AbstractEventLoop, asyncio.Queue[Event]]] = set()

    def publish(self, name: str, **data: str) -> None:
        event = Event(name, data)
        with self._lock:
            subscribers = tuple(self._subscribers)
        for loop, queue in subscribers:
            if loop.is_closed():
                continue

            def enqueue(q: asyncio.Queue[Event] = queue, item: Event = event) -> None:
                if q.full():
                    try:
                        q.get_nowait()
                    except asyncio.QueueEmpty:
                        pass
                q.put_nowait(item)

            loop.call_soon_threadsafe(enqueue)

    async def subscribe(self):
        loop = asyncio.get_running_loop()
        queue: asyncio.Queue[Event] = asyncio.Queue(maxsize=100)
        subscriber = (loop, queue)
        with self._lock:
            self._subscribers.add(subscriber)
        try:
            while True:
                yield await queue.get()
        finally:
            with self._lock:
                self._subscribers.discard(subscriber)
