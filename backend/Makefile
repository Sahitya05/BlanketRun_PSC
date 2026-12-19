.PHONY: build-BlanketRunApiFunction

build-BlanketRunApiFunction:
	mkdir -p "$(ARTIFACTS_DIR)/src"
	cp -R src/. "$(ARTIFACTS_DIR)/src/"
	cp requirements.txt "$(ARTIFACTS_DIR)/requirements.txt"
	python3 -m pip install --no-cache-dir --no-compile -r requirements.txt -t "$(ARTIFACTS_DIR)"
	find "$(ARTIFACTS_DIR)" -type d -name '__pycache__' -exec rm -rf {} +
	find "$(ARTIFACTS_DIR)" -type f \( -name '*.pyc' -o -name '*.pyo' \) -delete
