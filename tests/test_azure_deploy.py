"""Deployment boundary checks use temporary releases and mocked service control."""
import io
from pathlib import Path
import tarfile

import pytest

from scripts import deploy_azure as deploy


def bundle(tmp_path, extra=None):
    archive = tmp_path / 'release.tar.gz'
    with tarfile.open(archive, 'w:gz') as output:
        for name in deploy.REQUIRED:
            content = b'# application fixture\n'
            member = tarfile.TarInfo(name)
            member.size = len(content)
            output.addfile(member, io.BytesIO(content))
        if extra:
            output.addfile(extra)
    return archive


@pytest.mark.parametrize('command', ['deploy main', 'deploy ' + 'a' * 39, 'status; whoami',
                                    'deploy ' + 'a' * 40 + ' extra', '', 'bash'])
def test_ssh_command_cannot_run_arbitrary_shell(command):
    with pytest.raises(deploy.DeploymentError):
        deploy.parse_command(command)


def test_exact_deploy_and_status_commands():
    assert deploy.parse_command('status') == ('status', None)
    assert deploy.parse_command('deploy ' + 'a' * 40) == ('deploy', 'a' * 40)


@pytest.mark.parametrize('name,kind', [('../escape', tarfile.REGTYPE), ('/tmp/escape', tarfile.REGTYPE),
    ('data/app.sqlite3', tarfile.REGTYPE), ('backend/.env', tarfile.REGTYPE),
    ('backend/link', tarfile.SYMTYPE), ('backend/link', tarfile.LNKTYPE)])
def test_archive_cannot_write_data_or_escape_release(tmp_path, name, kind):
    member = tarfile.TarInfo(name)
    member.type, member.linkname = kind, '/tmp/escape'
    archive = bundle(tmp_path, member)
    destination = tmp_path / 'candidate'
    destination.mkdir()
    with pytest.raises(deploy.DeploymentError):
        deploy.extract_bundle(archive, destination)
    assert list(destination.iterdir()) == []


def test_valid_application_archive_extracts(tmp_path):
    archive = bundle(tmp_path)
    destination = tmp_path / 'candidate'
    destination.mkdir()
    deploy.extract_bundle(archive, destination)
    assert all((destination / name).is_file() for name in deploy.REQUIRED)


def test_failed_health_check_restores_previous_release(tmp_path, monkeypatch):
    old, candidate = tmp_path / 'old', tmp_path / 'candidate'
    old.mkdir()
    candidate.mkdir()
    (tmp_path / 'current').symlink_to(old)
    events = []
    monkeypatch.setattr(deploy, 'wait_for_analysis', lambda _: None)
    monkeypatch.setattr(deploy, 'backup_database', lambda *_: None)
    monkeypatch.setattr(deploy, 'service', lambda _, operation: events.append(operation))

    def health(_):
        if (tmp_path / 'current').resolve() == candidate:
            raise deploy.DeploymentError('new worker failed')
        assert (tmp_path / 'current').resolve() == old

    monkeypatch.setattr(deploy, 'wait_healthy', health)
    with pytest.raises(deploy.DeploymentError, match='new worker failed'):
        deploy.activate({}, tmp_path, candidate)
    assert (tmp_path / 'current').resolve() == old
    assert events == ['stop', 'start', 'stop', 'start']
    assert not (candidate / '.deployment-ok').exists()


def test_busy_analysis_does_not_stop_service(tmp_path, monkeypatch):
    old = tmp_path / 'old'
    old.mkdir()
    (tmp_path / 'current').symlink_to(old)
    def busy(_):
        raise deploy.DeploymentError('analysis still running')
    monkeypatch.setattr(deploy, 'wait_for_analysis', busy)
    monkeypatch.setattr(deploy, 'service', lambda *_: pytest.fail('service must stay running'))
    with pytest.raises(deploy.DeploymentError, match='analysis still running'):
        deploy.activate({}, tmp_path, tmp_path / 'candidate')
    assert (tmp_path / 'current').resolve() == old
