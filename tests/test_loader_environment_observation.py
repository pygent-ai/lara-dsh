"""Environment observation configuration tests (pygent >= 0.6.12)."""

from __future__ import annotations

from pathlib import Path

import pytest

import lara_shell.config.loader as loader
from lara_shell.config import load_run_config
from pygent.agent.pygent_v1.runtime.reminders import ReminderService


def _load(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, yaml_body: str):
    user_root = tmp_path / "user"
    user_root.mkdir(exist_ok=True)
    (user_root / "config.yaml").write_text(yaml_body, encoding="utf-8")
    monkeypatch.setattr(loader, "user_lara_root", lambda _home: user_root)
    return load_run_config(workspace_root=tmp_path / "workspace")


def test_environment_observation_defaults(tmp_path: Path, monkeypatch) -> None:
    config = _load(tmp_path, monkeypatch, "")
    assert config.environment_observation_enabled is True
    assert config.environment_observation_items == ("git", "cli", "skills")


def test_environment_observation_cli_and_skills_only(
    tmp_path: Path, monkeypatch
) -> None:
    config = _load(
        tmp_path,
        monkeypatch,
        "environment_observation:\n"
        "  enabled: true\n"
        "  items:\n"
        "    - 'cli'\n"
        "    - 'skills'\n",
    )
    assert config.environment_observation_enabled is True
    assert config.environment_observation_items == ("cli", "skills")


def test_environment_observation_disabled(tmp_path: Path, monkeypatch) -> None:
    config = _load(
        tmp_path,
        monkeypatch,
        "environment_observation:\n"
        "  enabled: false\n"
        "  items:\n"
        "    - 'cli'\n",
    )
    assert config.environment_observation_enabled is False


def test_environment_observation_rejects_unknown_item(
    tmp_path: Path, monkeypatch
) -> None:
    with pytest.raises(ValueError, match="unknown items"):
        _load(
            tmp_path,
            monkeypatch,
            "environment_observation:\n"
            "  items:\n"
            "    - 'git'\n"
            "    - 'browser'\n",
        )


def test_environment_observation_items_must_be_list(
    tmp_path: Path, monkeypatch
) -> None:
    with pytest.raises(ValueError, match="must be a list"):
        _load(
            tmp_path,
            monkeypatch,
            "environment_observation:\n  items: cli\n",
        )


def test_environment_observation_reaches_reminder_scope(
    tmp_path: Path, monkeypatch
) -> None:
    config = _load(
        tmp_path,
        monkeypatch,
        "environment_observation:\n"
        "  items:\n"
        "    - 'cli'\n"
        "    - 'skills'\n",
    )
    scope = ReminderService(config).scope("probe")
    assert scope.observation_items == ("cli", "skills")
