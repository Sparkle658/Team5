"""Exercise restart and real port-conflict checks with loopback TCP sockets."""
import socket
import unittest
from unittest.mock import patch

from scripts.serve_team import preflight


def check_port(port):
    with patch("scripts.serve_team.importlib.util.find_spec", return_value=object()), \
            patch("scripts.serve_team.shutil.which", return_value="/usr/bin/tool"):
        preflight({"TEAM5_HOST": "127.0.0.1", "TEAM5_PORT": str(port)})


class ServerPortTests(unittest.TestCase):
    def test_live_listener_is_rejected(self):
        with socket.create_server(("127.0.0.1", 0)) as listener:
            with self.assertRaisesRegex(ValueError, "사용할 수 없습니다"):
                check_port(listener.getsockname()[1])

    def test_recently_closed_connection_does_not_block_restart(self):
        with socket.create_server(("127.0.0.1", 0)) as listener:
            listener.settimeout(2)
            address = listener.getsockname()
            with socket.create_connection(address, timeout=2) as client:
                connection, _ = listener.accept()
                with connection:
                    connection.settimeout(2)
                    # The server closes first, leaving its port in TIME_WAIT.
                    connection.shutdown(socket.SHUT_WR)
                    self.assertEqual(client.recv(1), b"")
                    client.shutdown(socket.SHUT_WR)
                    self.assertEqual(connection.recv(1), b"")
        check_port(address[1])


if __name__ == "__main__":
    unittest.main()
