import pytest

from app.git_layer import GitLayer
from app.store import Store


@pytest.fixture
def store(tmp_path):
    value = Store(tmp_path / "data", git=GitLayer(tmp_path / "data", debounce_seconds=60))
    yield value
    value.git.close()


@pytest.fixture
def make_map(store):
    def create(title="Idea", seed="seed paragraph"):
        record = store.create_map(title, seed)
        center = store.add_node(record["id"], "idea", title, seed, parent=None, draft=True)
        return record, center

    return create
