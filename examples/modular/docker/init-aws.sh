#!/bin/sh
set -eu

aws s3api create-bucket --bucket "$STORAGE_MS_TASK_CONSTRUCAO_BUCKET"
aws sns create-topic --name "${NOTIFICATION_MS_TASK_TOPIC_CRIACAO_TASK_ARN##*:}"
