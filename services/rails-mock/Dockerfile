FROM python:3.12-slim
COPY --from=ghcr.io/astral-sh/uv:latest /uv /usr/local/bin/uv
WORKDIR /srv
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project
COPY railsmock ./railsmock
ENV MOCK_DB_PATH=/data/rails-mock.sqlite3 PORT=8080
VOLUME /data
EXPOSE 8080
CMD ["sh", "-c", "uv run --no-dev uvicorn railsmock.main:create_app --factory --host 0.0.0.0 --port ${PORT}"]
