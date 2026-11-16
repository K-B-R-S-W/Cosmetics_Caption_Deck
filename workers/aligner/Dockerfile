# CaptionDeck aligner worker image (Fly Machine, no HTTP service).
#
# Build context: workers/aligner/   Runtime: python -m aligner_worker.runner
#
# Secrets are NEVER baked in. They arrive at runtime through `fly secrets set`.
# The ENV/ARG values below are non-secret paths, versions and settings only.
#
# Python 3.13 on purpose: the Colab test that proved the result ran on 3.13 with
# the pins in requirements.txt, so the image reproduces the tested environment.
#
# Two stages keep the final image small, because a smaller image starts faster:
#   builder: has git (needed to install ctc-forced-aligner from GitHub) and
#            builds the virtualenv.
#   final:   python + ffmpeg + the virtualenv + the baked model.

# ------------------------------- builder --------------------------------------
FROM python:3.13-slim-bookworm AS builder

ENV PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

RUN apt-get update \
    && apt-get install -y --no-install-recommends git ca-certificates build-essential \
    && rm -rf /var/lib/apt/lists/*

RUN python -m venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"

# requirements.txt pins EXACT versions: torch as the +cpu build, and
# ctc-forced-aligner at a commit. The extra index below only makes the +cpu
# wheels findable; the pins decide what is installed.
COPY requirements.txt ./
RUN pip install --extra-index-url https://download.pytorch.org/whl/cpu -r requirements.txt

# -------------------------------- final ---------------------------------------
FROM python:3.13-slim-bookworm

# Exact model revision from the Colab probe (MahmoudAshraf/mms-300m-1130-forced-aligner).
ARG MODEL_REVISION=49402e9577b1158620820667c218cd494cc44486

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PATH="/opt/venv/bin:$PATH" \
    ALIGNER_DATA_DIR=/tmp/aligner \
    ALIGNER_MODEL_DIR=/opt/model \
    HF_HOME=/opt/hf

# ffmpeg: ctc-forced-aligner decodes audio by running the ffmpeg CLI (the Colab
# probe showed this is the only external program the package calls; no perl).
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates ffmpeg \
    && rm -rf /var/lib/apt/lists/*

RUN groupadd --gid 10001 aligner \
    && useradd --uid 10001 --gid aligner --create-home --shell /usr/sbin/nologin aligner \
    && mkdir -p /app /tmp/aligner /opt/hf /opt/model \
    && chown -R aligner:aligner /app /tmp/aligner /opt/hf /opt/model

COPY --from=builder /opt/venv /opt/venv

WORKDIR /app
USER aligner

# Bake the model at the pinned revision so a cold start downloads nothing. Only
# the safetensors weights and the tokenizer/config files are fetched (the repo
# also holds a duplicate pytorch_model.bin that would add about 1.2 GB).
# This is the one step that needs the network at build time.
RUN python - <<PY
from huggingface_hub import snapshot_download
snapshot_download(
    repo_id="MahmoudAshraf/mms-300m-1130-forced-aligner",
    revision="${MODEL_REVISION}",
    local_dir="/opt/model",
    allow_patterns=[
        "config.json", "model.safetensors", "preprocessor_config.json",
        "special_tokens_map.json", "tokenizer_config.json", "vocab.json",
    ],
)
PY

# From here on the runtime must never reach out for the model.
ENV HF_HUB_OFFLINE=1 \
    TRANSFORMERS_OFFLINE=1

# Smoke tests: they fail the build instead of failing on the first real job.
# 1) the model loads from the local directory; 2) Sinhala + English romanization
#    returns one token list per word.
RUN python - <<'PY'
import torch
from ctc_forced_aligner import load_alignment_model, preprocess_text
model, tokenizer = load_alignment_model("cpu", model_path="/opt/model", dtype=torch.float32)
source = "The Ordinary බ්‍රෑන්ඩ් එකේ Glycolic Toning එකද?"
tokens, text = preprocess_text(
    source,
    romanize=True, language="sin", split_size="word",
)
words = [w for w in text if w != "<star>"]
assert len(words) == len(source.split()), words
print("model + romanization smoke test ok:", len(words), "words")
PY

COPY --chown=aligner:aligner aligner_worker/ /app/aligner_worker/

CMD ["python", "-m", "aligner_worker.runner"]
