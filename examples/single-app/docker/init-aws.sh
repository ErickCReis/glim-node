#!/bin/sh
set -eu

aws s3api create-bucket --bucket "$STORAGE_CONSTRUCAO_BUCKET"
aws sns create-topic --name "${NOTIFICATION_TOPIC_CRIACAO_TASK_ARN##*:}"
