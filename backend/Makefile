.PHONY: build-BlanketRunApiFunction
build-BlanketRunApiFunction:
	powershell -NoProfile -Command "New-Item -ItemType Directory -Force -Path '$(ARTIFACTS_DIR)/src' | Out-Null"
	powershell -NoProfile -Command "Copy-Item -Path 'src/*' -Destination '$(ARTIFACTS_DIR)/src/' -Recurse -Force"
	powershell -NoProfile -Command "Copy-Item -Path 'lambda-requirements.txt' -Destination '$(ARTIFACTS_DIR)/requirements.txt' -Force"
	python -m pip install --no-cache-dir --no-compile --platform manylinux2014_x86_64 --python-version 3.12 --implementation cp --abi cp312 --only-binary=:all: -r lambda-requirements.txt -t "$(ARTIFACTS_DIR)"
