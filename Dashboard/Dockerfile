FROM node:22-bookworm-slim

ENV PORT=10000
WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 python3-venv \
    && rm -rf /var/lib/apt/lists/*

RUN python3 -m venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"
ENV PYTHON="/opt/venv/bin/python"

COPY requirements-lake.txt ./requirements-lake.txt
RUN python -m pip install --no-cache-dir -r requirements-lake.txt

COPY . .

EXPOSE 10000
CMD ["node", "server.mjs"]
