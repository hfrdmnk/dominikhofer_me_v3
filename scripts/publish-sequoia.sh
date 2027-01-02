#!/bin/sh
# Publishes eligible posts to Standard Site, without posting them to Bluesky, so that the build can
# link their documents. With --bluesky, posts them to Bluesky instead, which must wait for the deploy.
set -eu

root_dir=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
source_config=${SEQUOIA_SOURCE_CONFIG:-"$root_dir/sequoia.json"}
content_dir=${SEQUOIA_CONTENT_DIR:-"$root_dir/content/posts"}
# Workers Builds caches node_modules/.astro between builds, which keeps Sequoia's state.
runtime_dir=${SEQUOIA_RUNTIME_DIR:-"$root_dir/node_modules/.astro/sequoia"}
runtime_config="$runtime_dir/sequoia.json"
state_file="$runtime_dir/.sequoia-state.json"
ignore_file=$(mktemp)
eligible_file=$(mktemp)
stage_dir="$runtime_dir/stage"
export ATP_IDENTIFIER="${ATP_IDENTIFIER:-dominikhofer.me}"
export PDS_URL="${PDS_URL:-https://eurosky.social}"

bluesky=false
if [ "${1:-}" = "--bluesky" ]; then
    bluesky=true
    shift
fi

cleanup() {
    rm -f "$ignore_file" "$eligible_file" "$runtime_config"
    rm -rf "$stage_dir"
}

trap cleanup EXIT HUP INT TERM

if [ ! -f "$source_config" ]; then
    echo "Missing Sequoia configuration: $source_config" >&2
    exit 1
fi

# The Workers Builds image does not include jq.
if ! command -v jq >/dev/null 2>&1; then
    jq_dir="$runtime_dir/bin"
    mkdir -p "$jq_dir"
    if [ ! -x "$jq_dir/jq" ]; then
        curl --fail --silent --show-error --location --retry 3 \
            https://github.com/jqlang/jq/releases/download/jq-1.8.1/jq-linux-amd64 \
            --output "$jq_dir/jq.download"
        echo "020468de7539ce70ef1bceaf7cde2e8c4f2ca6c3afb84642aabc5c97d9fc2a0d  $jq_dir/jq.download" | sha256sum --check
        chmod +x "$jq_dir/jq.download"
        mv "$jq_dir/jq.download" "$jq_dir/jq"
    fi
    PATH="$jq_dir:$PATH"
    export PATH
fi

frontmatter_is_true() {
    awk -v field="$2" '
        NR == 1 && $0 == "---" {
            in_frontmatter = 1
            next
        }
        in_frontmatter && $0 == "---" {
            exit
        }
        in_frontmatter {
            line = tolower($0)
            pattern = "^[[:space:]]*" field ":[[:space:]]*true[[:space:]]*($|#)"
            if (line ~ pattern) {
                found = 1
                exit
            }
        }
        END {
            exit found ? 0 : 1
        }
    ' "$1"
}

frontmatter_value() {
    awk -v field="$2" '
        NR == 1 && $0 == "---" {
            in_frontmatter = 1
            next
        }
        in_frontmatter && $0 == "---" {
            exit
        }
        in_frontmatter {
            line = $0
            lower = tolower(line)
            pattern = "^[[:space:]]*" field ":[[:space:]]*"
            if (lower ~ pattern) {
                sub(/^[[:space:]]*[^:]+:[[:space:]]*/, "", line)
                sub(/[[:space:]]*#[[:space:]].*$/, "", line)
                gsub(/^["'\'']|["'\'']$/, "", line)
                print line
                exit
            }
        }
    ' "$1"
}

# Like the site, reads dates without an offset in Zurich time and holds back future posts.
# Dates before yesterday are settled without starting Node. If the check fails, the post is held back.
is_scheduled() {
    date=$(frontmatter_value "$1" date)
    if [ -z "$date" ]; then
        return 1
    fi

    day=$(printf '%.10s' "$date" | tr -d '-')
    case "$day" in
        ""|*[!0-9]*) ;;
        *) if [ "$day" -lt "$yesterday" ]; then return 1; fi ;;
    esac

    ! TZ=Europe/Zurich node -e '
        const value = process.argv[1];
        const date = new Date(value.length === 10 ? `${value}T00:00:00` : value);
        process.exit(date <= new Date() ? 0 : 1);
    ' "$date" < /dev/null
}

set_frontmatter_at_uri() {
    file=$1
    at_uri=$2
    rewritten=$(mktemp)

    awk -v at_uri="$at_uri" '
        NR == 1 && $0 == "---" {
            print
            in_frontmatter = 1
            next
        }
        in_frontmatter && $0 == "---" {
            if (!found) {
                print "atUri: \"" at_uri "\""
            }
            print
            in_frontmatter = 0
            next
        }
        in_frontmatter {
            line = tolower($0)
            if (line ~ /^[[:space:]]*aturi:[[:space:]]*/) {
                print "atUri: \"" at_uri "\""
                found = 1
                next
            }
        }
        {
            print
        }
    ' "$file" > "$rewritten"
    mv "$rewritten" "$file"
}

state_at_uri() {
    relative_path=$1

    if [ ! -f "$state_file" ]; then
        return
    fi

    jq -r --arg key "stage/$relative_path" '.posts[$key].atUri // empty' "$state_file"
}

# Makes Sequoia post recent documents that have no Bluesky post yet, once their pages are live.
# The documents in the PDS decide, because the local state can be lost between builds.
queue_bluesky_posts() {
    max_age_days=$(jq '.bluesky.maxAgeDays' "$source_config")
    cutoff=$(node -p "new Date(Date.now() - $max_age_days * 864e5).toISOString()")
    site_url=$(jq -r '.siteUrl' "$source_config")

    jq -r --arg cutoff "$cutoff" \
        '.posts[] | select(.bskyPostRef == null and .lastPublished > $cutoff) | .atUri' "$state_file" |
    while IFS=/ read -r _ _ repo collection rkey; do
        record=$(curl --fail --silent --show-error --retry 3 \
            "$PDS_URL/xrpc/com.atproto.repo.getRecord?repo=$repo&collection=$collection&rkey=$rkey")
        url=$(printf '%s' "$record" | jq -r --arg cutoff "$cutoff" --arg site_url "$site_url" \
            '.value | select(.bskyPostRef == null and .publishedAt > $cutoff) | $site_url + .path')
        if [ -n "$url" ]; then
            echo "Waiting for $url"
            curl --fail --silent --show-error --location --output /dev/null \
                --connect-timeout 10 --max-time 30 \
                --retry 12 --retry-all-errors --retry-delay 5 "$url"
        fi
        # Sequoia only looks at posts whose content hash changed.
        printf '%s' "$record" | jq --slurpfile state "$state_file" --arg url "$url" '
            . as $record | $state[0] | .posts |= map_values(
                if .atUri != $record.uri then .
                elif $url != "" then .contentHash = ""
                else .bskyPostRef = $record.value.bskyPostRef end)' > "$state_file.new"
        mv "$state_file.new" "$state_file"
    done
}

printf '%s\n' '_index.md' > "$ignore_file"
yesterday=$(node -p 'new Date(Date.now() - 864e5).toISOString().slice(0, 10).replaceAll("-", "")')

find "$content_dir" -type f \( -name '*.md' -o -name '*.mdx' -o -name '*.qmd' \) |
while IFS= read -r file; do
    archived=false
    draft=false
    feed_only=false

    if frontmatter_is_true "$file" archived; then archived=true; fi
    if frontmatter_is_true "$file" draft; then draft=true; fi
    if frontmatter_is_true "$file" feed_only; then feed_only=true; fi

    if [ "$archived" = true ] && [ "$feed_only" = true ]; then
        echo "$file cannot set both archived and feed_only." >&2
        exit 1
    fi

    if [ "$archived" = true ]; then
        at_uri=$(frontmatter_value "$file" aturi)
        if [ -z "$at_uri" ]; then
            at_uri=$(state_at_uri "${file#"$content_dir"/}")
        fi
        if [ -n "$at_uri" ]; then
            echo "Previously published archived post must be deleted from Standard Site first:" >&2
            echo "  File: $file" >&2
            echo "  Record: $at_uri" >&2
            echo "Delete the record from the PDS, remove atUri from frontmatter, and retry." >&2
            exit 1
        fi
    fi

    if [ "$archived" = true ] || [ "$draft" = true ] || is_scheduled "$file"; then
        printf '%s\n' "${file#"$content_dir"/}"
    else
        printf '%s\n' "$file" >> "$eligible_file"
    fi
done >> "$ignore_file"

ignore_json=$(jq -Rsc 'split("\n") | map(select(length > 0))' "$ignore_file")

mkdir -p "$runtime_dir"
rm -rf "$stage_dir"
mkdir -p "$stage_dir"

while IFS= read -r file; do
    relative_path=${file#"$content_dir"/}
    destination="$stage_dir/$relative_path"
    source_directory=$(dirname "$file")
    destination_directory=$(dirname "$destination")

    mkdir -p "$destination_directory"

    if [ "$(basename "$file")" = "index.md" ]; then
        cp -R "$source_directory/." "$destination_directory/"
    else
        cp "$file" "$destination"
    fi

    cover=$(
        awk '
            NR == 1 && $0 == "---" {
                in_frontmatter = 1
                next
            }
            in_frontmatter && $0 == "---" {
                exit
            }
            in_frontmatter && /^[[:space:]]*cover:[[:space:]]*/ {
                sub(/^[[:space:]]*cover:[[:space:]]*/, "")
                gsub(/^["'\'']|["'\'']$/, "")
                print
                exit
            }
        ' "$file"
    )

    case "$cover" in
        ""|http://*|https://*) ;;
        *)
            cover_path="$source_directory/$cover"
            if [ -f "$cover_path" ]; then
                rewritten=$(mktemp)
                awk -v cover_path="$cover_path" '
                    NR == 1 && $0 == "---" {
                        in_frontmatter = 1
                    }
                    in_frontmatter && NR > 1 && $0 == "---" {
                        in_frontmatter = 0
                    }
                    in_frontmatter && /^[[:space:]]*cover:[[:space:]]*/ {
                        print "cover: \"" cover_path "\""
                        next
                    }
                    {
                        print
                    }
                ' "$destination" > "$rewritten"
                mv "$rewritten" "$destination"
            fi
            ;;
    esac

    at_uri=$(state_at_uri "$relative_path")
    if [ -n "$at_uri" ]; then
        set_frontmatter_at_uri "$destination" "$at_uri"
    fi
done < "$eligible_file"

# Sequoia drops a post's Bluesky reference from its state when Bluesky is disabled, so the first
# pass sets an age limit that no post meets. It is negative because Sequoia reads dates without an
# offset in the machine's time zone, which can put a new post a few hours ahead.
jq \
    --argjson bluesky "$bluesky" \
    --arg content_dir "$stage_dir" \
    --arg public_dir "$root_dir/static" \
    --arg output_dir "$root_dir/.cloudflare/output/v1/workers/default/assets" \
    --argjson ignore "$ignore_json" \
    '.contentDir = $content_dir
    | .publicDir = $public_dir
    | .outputDir = $output_dir
    | .ignore = $ignore
    | .frontmatter.draft = "draft"
    | if $bluesky then . else .bluesky.maxAgeDays = -2 end' \
    "$source_config" > "$runtime_config"

if [ "${1:-}" = "--print-config" ]; then
    cat "$runtime_config"
    exit
fi

if [ "$bluesky" = true ]; then
    queue_bluesky_posts
fi

cd "$runtime_dir"
"$root_dir/node_modules/.bin/sequoia" publish "$@"

for argument in "$@"; do
    if [ "$argument" = "--dry-run" ] || [ "$argument" = "-n" ]; then
        exit
    fi
done

while IFS= read -r file; do
    relative_path=${file#"$content_dir"/}
    staged_file="$stage_dir/$relative_path"
    at_uri=$(frontmatter_value "$staged_file" aturi)
    if [ -n "$at_uri" ]; then
        set_frontmatter_at_uri "$file" "$at_uri"
    fi
done < "$eligible_file"
