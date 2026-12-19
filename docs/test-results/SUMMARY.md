# Test results - Phases 1-4

Code under test: commit `15ebb83` (Phase 4). Command (from `backend/`):
`python -m pytest -v --junitxml=../docs/test-results/junit.xml --cov=src --cov-report=term-missing`

| Result | Count |
|---|---|
| Passed | 344 |
| Failed / errors | 0 |
| Skipped | 0 |
| **Total** | **344** |
| Line coverage (src/) | **97%** (1876 statements, 58 missed) |

Tests by area: api: 117, integration: 147, unit: 80.
Phase 2-3 tests (193) are unchanged and included in the totals.

Environment of this run:
```
Python 3.12.3
Linux-6.18.44-fc-v2771-x86_64-with-glibc2.39
boto3                      1.35.99
cryptography               50.0.2
moto                       5.0.27
PyJWT                      2.10.1
pytest                     8.3.4
pytest-cov                 6.0.0
```
Files in this folder: `pytest-full-output.txt` (every test name + per-file coverage with missed lines),
`junit.xml` (machine-readable), `environment.txt`.

Note on DynamoDB tests: they use the `moto` mock, and the moto client is serialised in the concurrency tests
(see `docs/TESTING.md`). They have not been run against real AWS.
