#!/bin/sh

bun install

bun run migrate:up

bun run dev
