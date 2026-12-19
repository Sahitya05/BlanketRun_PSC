import pytest

from app.config import Settings


def test_weak_secret_rejected_in_production():
    with pytest.raises(ValueError):
        Settings(app_env="production", secret_key="change-me-to-a-long-random-string", _env_file=None)


def test_strong_secret_allowed_in_production():
    s = Settings(app_env="production", secret_key="x" * 40, _env_file=None)
    assert s.app_env == "production"


def test_placeholder_allowed_in_development():
    assert Settings(app_env="development", _env_file=None).app_env == "development"
