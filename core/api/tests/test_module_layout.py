"""One file, one job. A module's files may only hold what their name says
(docs/backend.md, "How to build a feature or an API"):

- views.py: imports and View classes. No helpers, no constants, no queries.
- serializers.py: imports and request serializers. No response shaping.
- presenters.py: functions that build response JSON. No classes, no queries of their own.
"""

import ast
from pathlib import Path

import pytest

MODULES = Path(__file__).resolve().parent.parent / "modules"

ALLOWED = {
    "views.py": (ast.Import, ast.ImportFrom, ast.ClassDef),
    "serializers.py": (ast.Import, ast.ImportFrom, ast.ClassDef, ast.Assign),
    "presenters.py": (ast.Import, ast.ImportFrom, ast.FunctionDef),
}


def _files() -> list[tuple[str, Path]]:
    return [
        (f"{path.parent.name}/{name}", path)
        for name in ALLOWED
        for path in sorted(MODULES.glob(f"*/{name}"))
    ]


@pytest.mark.parametrize(("label", "path"), _files(), ids=lambda v: v if isinstance(v, str) else "")
def test_file_holds_only_its_own_kind_of_code(label: str, path: Path) -> None:
    tree = ast.parse(path.read_text(encoding="utf-8"))
    kind = path.name
    offenders = []
    for node in tree.body:
        is_docstring = isinstance(node, ast.Expr) and isinstance(node.value, ast.Constant)
        if not (is_docstring or isinstance(node, ALLOWED[kind])):
            offenders.append(f"line {node.lineno}: {type(node).__name__}")
    assert not offenders, f"{label} holds code that belongs elsewhere: {offenders}"


@pytest.mark.parametrize(("label", "path"), _files(), ids=lambda v: v if isinstance(v, str) else "")
def test_views_and_serializers_have_no_functions_or_queries(label: str, path: Path) -> None:
    if path.name == "presenters.py":
        return
    source = path.read_text(encoding="utf-8")
    assert ".objects." not in source, f"{label} queries the database; that belongs in service.py"
    tree = ast.parse(source)
    for node in ast.walk(tree):
        if isinstance(node, ast.ClassDef) and path.name == "views.py":
            assert node.name.endswith("View"), f"{label}: {node.name} is not a View"
