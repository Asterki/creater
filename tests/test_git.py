import subprocess

from app.git_layer import GitLayer
from app.store import Store


def test_mutations_commit_to_real_data_repo(tmp_path):
    data = tmp_path / "git-data"
    git = GitLayer(data, debounce_seconds=60)
    store = Store(data, git=git)
    record = store.create_map("Git Map", "seed")
    git.flush()
    center = store.add_node(record["id"], "idea", "Git Map", parent=None)
    git.flush()
    log = subprocess.run(
        ["git", "-C", str(data), "log", "--oneline"],
        text=True,
        capture_output=True,
        check=True,
    ).stdout
    assert f"creater: add {center['id']} (idea)" in log
    assert f"creater: create {record['id']} (map)" in log
    author = subprocess.run(
        ["git", "-C", str(data), "log", "-1", "--format=%an <%ae>"],
        text=True,
        capture_output=True,
        check=True,
    ).stdout.strip()
    assert author == "Creater <creater@noble3.local>"
    git.close()


def test_data_root_gets_its_own_repo_inside_code_repo(tmp_path):
    code = tmp_path / "code"
    code.mkdir()
    subprocess.run(["git", "init", str(code)], capture_output=True, check=True)
    data = code / "data"
    git = GitLayer(data, debounce_seconds=60)
    top_level = subprocess.run(
        ["git", "-C", str(data), "rev-parse", "--show-toplevel"],
        text=True,
        capture_output=True,
        check=True,
    ).stdout.strip()
    assert top_level == str(data)
    git.close()
