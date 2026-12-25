# CDCF Python API Client

Python client library and CLI for the CDCF CMS REST API and WPGraphQL. Wraps all `cdcf/v1` WordPress endpoints, the Next.js revalidation endpoint, and GraphQL translation queries, reading credentials from env files so secrets are never exposed to callers.

Credential loading is **target-aware**:

- `target="local"` (default) — merges `.env` then `.env.local`. Points at the local docker-compose stack.
- `target="staging"` — merges `.env` then `.env.staging`. Points at the staging frontend (today shares the production WP backend).
- `target="production"` — merges `.env` then `.env.production`. Points at the live `cms.catholicdigitalcommons.org` and `catholicdigitalcommons.org`.

The library accepts the target via constructor (`CdcfClient(target="production")`); the CLI accepts it as a top-level flag (`scripts/cdcf_api.py --target staging <command> …`).

## Setup

Requires Python 3.10+. Uses [uv](https://docs.astral.sh/uv/) for fast virtual environment management.

```bash
# From the project root
uv venv scripts/.venv
uv pip install -r scripts/requirements.txt --python scripts/.venv/bin/python
```

<details>
<summary>Alternative: using standard venv</summary>

```bash
python3 -m venv scripts/.venv
scripts/.venv/bin/pip install -r scripts/requirements.txt
```

</details>

## Environment Variables

The client reads credentials automatically from the project root. The override file is `.env.local` for `--target local` (default) or `.env.production` for `--target production`; in both cases `.env` is loaded first as a base.

| Variable            | Override file | Description                                                                                                                                       |
| ------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `WP_REST_URL`       | override      | WordPress REST base URL — host-perspective. Local: `http://localhost:8000/wp-json`. Production: `https://cms.catholicdigitalcommons.org/wp-json`. |
| `WP_GRAPHQL_URL`    | override      | WPGraphQL endpoint — host-perspective. Local: `http://localhost:8000/graphql`. Production: `https://cms.catholicdigitalcommons.org/graphql`.      |
| `WP_APP_USERNAME`   | override      | WordPress Application Password username                                                                                                           |
| `WP_APP_PASSWORD`   | override      | WordPress Application Password                                                                                                                    |
| `WP_PREVIEW_SECRET` | override      | Shared secret for Next.js preview/revalidation (differs between local and prod)                                                                   |
| `NEXTJS_URL`        | override      | Next.js base URL (defaults to `http://localhost:3000` for `--target local`)                                                                       |

For production targeting, copy `.env.production.example` to `.env.production` and fill in the live values. The file is gitignored.

## CLI Usage

Run commands via the virtual environment Python:

```bash
scripts/.venv/bin/python scripts/cdcf_api.py <command> [options]
```

Or activate the venv first:

```bash
source scripts/.venv/bin/activate
python scripts/cdcf_api.py <command> [options]
```

All commands output pretty-printed JSON. Errors are printed to stderr with the HTTP status code and response body.

### Available Commands

#### Relationship Fields

```bash
# Read an ACF relationship field
python scripts/cdcf_api.py get-relationship --post-id 5 --field team_members

# Update an ACF relationship field (list of post IDs)
python scripts/cdcf_api.py update-relationship --post-id 5 --field team_members --value 10 12 14

# Link a WordPress user (a blog author) to their team_member bio card
# (sets author_team_member on the user; pass --team-member-id 0 to clear).
# Needed because /relationship is post-only and ACF free doesn't expose
# user fields over core REST.
python scripts/cdcf_api.py link-author-team-member --user-id 5 --team-member-id 1368
```

#### Post Meta / ACF Fields

```bash
# Get a full post object (includes meta)
python scripts/cdcf_api.py get-post --post-id 702 --post-type team_member

# Read all meta/ACF fields for a post
python scripts/cdcf_api.py get-meta --post-id 702 --post-type team_member

# Read a single meta field
python scripts/cdcf_api.py get-meta --post-id 702 --post-type team_member --field member_title

# Update one or more meta/ACF fields
python scripts/cdcf_api.py update-meta --post-id 702 --post-type team_member \
  --fields '{"member_title": "AI Governance Specialist"}'
```

**Supported `--post-type` values (REST API slugs):** `posts`, `pages`, `project`, `team_member`, `community_channel`, `local_group`, `acad_collab`, `sponsor`, `partner`, `stat_item`, `community_project`

#### Content Creation (with auto-translation)

```bash
# Create a team member (linked to About page)
python scripts/cdcf_api.py create-team-member \
  --title "Jane Doe" \
  --content "<p>Software engineer and community organizer.</p>" \
  --council technical_council \
  --member-title "Lead Developer" \
  --member-role "Backend Architecture" \
  --member-github-url "https://github.com/janedoe"

# Create an academic council member (linked to an academic collaboration post)
python scripts/cdcf_api.py create-team-member \
  --title "Dr. John Smith" \
  --content "<p>Professor of Computer Science.</p>" \
  --council academic_council \
  --collab-post-id 601 \
  --member-title "Department Chair"

# Create a community channel
python scripts/cdcf_api.py create-community-channel \
  --title "CDCF Discord" \
  --channel-description "Main community chat server" \
  --channel-url "https://discord.gg/example" \
  --channel-icon discord

# Create a local group
python scripts/cdcf_api.py create-local-group \
  --title "Catholic Developers Rome" \
  --group-description "Monthly meetup for Catholic developers in Rome" \
  --group-url "https://example.com/rome" \
  --group-location "Rome, Italy"

# Create an academic collaboration
python scripts/cdcf_api.py create-academic-collaboration \
  --title "University Name" \
  --collab-description "Description of collaboration" \
  --collab-university "University Name" \
  --collab-department "Computer Science" \
  --collab-website-url "https://example.edu"
```

##### Team Member Council Types

| Council           | `--council` value   | Linked to                                        | Notes                       |
| ----------------- | ------------------- | ------------------------------------------------ | --------------------------- |
| Board             | `team_members`      | About page `team_members` field                  |                             |
| Ecclesial Council | `ecclesial_council` | About page `ecclesial_council` field             |                             |
| Technical Council | `technical_council` | About page `technical_council` field             |                             |
| Academic Council  | `academic_council`  | Academic collaboration `collab_governance` field | Requires `--collab-post-id` |

#### Public Submissions

```bash
# Refer a local group
python scripts/cdcf_api.py refer-local-group \
  --group-name "Catholic Tech NYC" \
  --description "A community of Catholic technologists in New York" \
  --url "https://example.com/nyc" \
  --submitter-name "John Smith" \
  --submitter-email "john@example.com" \
  --location "New York, NY"

# Request a verification code for project submission
python scripts/cdcf_api.py submit-project-send-code \
  --project-name "Parish App" \
  --description "Mobile app for parish management" \
  --url "https://parishapp.example.com" \
  --submitter-name "John Smith" \
  --submitter-email "john@example.com"

# Submit a project with verification code
python scripts/cdcf_api.py submit-project \
  --project-name "Parish App" \
  --description "Mobile app for parish management" \
  --url "https://parishapp.example.com" \
  --submitter-name "John Smith" \
  --submitter-email "john@example.com" \
  --verification-code "123456" \
  --repo-urls "https://github.com/example/parish-app"
```

#### Translation

```bash
# Translate a post to another language via OpenAI
python scripts/cdcf_api.py translate-post --source-id 255 --target-lang it

# Deploy translated content to an existing post. On articles and text pages,
# readers are told that it was translated automatically; add --reviewed when
# a person wrote or checked the text
python scripts/cdcf_api.py deploy-translation \
  --source-id 255 \
  --target-lang it \
  --content "<p>Contenuto tradotto.</p>" \
  --title "Titolo tradotto"

# Link translation post IDs across languages
python scripts/cdcf_api.py link-translations --translations '{"en": 10, "it": 12, "es": 14}'
```

#### Project Status

```bash
# Update project approval status
python scripts/cdcf_api.py update-project-status --post-id 42 --status approved
```

#### GraphQL Queries

```bash
# Get all translation post IDs for a page
python scripts/cdcf_api.py get-translation-ids --post-id 5
# Output: {"en": 5, "it": 12, "es": 14, "fr": 16, "pt": 18, "de": 20}

# Get translation IDs for a specific post type. --post-type accepts either
# the WP slug (team_member) or the WPGraphQL name (teamMember).
python scripts/cdcf_api.py get-translation-ids --post-id 100 --post-type project
python scripts/cdcf_api.py get-translation-ids --post-id 200 --post-type team_member

# Get the language of a post
python scripts/cdcf_api.py get-post-language --post-id 12
# Output: {"post_id": 12, "language": "it"}

# Run an arbitrary GraphQL query
python scripts/cdcf_api.py graphql \
  --query '{ pages(first: 5) { nodes { databaseId title slug } } }'

# With variables
python scripts/cdcf_api.py graphql \
  --query 'query ($id: ID!) { page(id: $id, idType: DATABASE_ID) { title slug } }' \
  --variables '{"id": 5}'
```

**Supported `--post-type` values:** the WordPress slug **or** the WPGraphQL single name is accepted (they're normalized internally): `page`, `post`, `project`, `team_member`/`teamMember`, `community_channel`/`communityChannel`, `local_group`/`localGroup`, `acad_collab`/`academicCollaboration`, `community_project`/`communityProject`, `sponsor`, `partner`, `stat_item`/`statItem`. An unknown id for the given type raises a clear error rather than returning empty.

#### Cache Revalidation

```bash
# Revalidate a specific path
python scripts/cdcf_api.py revalidate --path /about

# Revalidate by cache tags
python scripts/cdcf_api.py revalidate --tags sitemap posts

# Revalidate both path and tags
python scripts/cdcf_api.py revalidate --path /projects --tags projects
```

## Library Usage

**Important:** The module is located at `scripts/cdcf_api.py`. When importing from inline Python or scripts outside the `scripts/` directory, you must add the path manually:

```python
import sys
sys.path.insert(0, "scripts")
from cdcf_api import CdcfClient
```

For scripts inside the `scripts/` directory, import directly:

```python
from cdcf_api import CdcfClient

client = CdcfClient()                       # local stack
# client = CdcfClient(target="production")  # live CMS

# Read all meta/ACF fields for a post
meta = client.get_meta(post_id=702, post_type="team_member")

# Read a single field
title = client.get_meta(post_id=702, post_type="team_member", field="member_title")

# Update meta/ACF fields
client.update_meta(post_id=702, post_type="team_member", member_title="Lead Dev")

# Read a relationship field
members = client.get_relationship(post_id=5, field="team_members")

# Create a team member with auto-translation to all languages
result = client.create_team_member(
    title="Jane Doe",
    content="<p>Software engineer.</p>",
    council="technical_council",
    member_role="Backend Architecture",
)
print(result["translations"])  # {"en": 100, "it": 101, "es": 102, ...}

# Create an academic council member linked to a collaboration post
result = client.create_team_member(
    title="Dr. John Smith",
    content="<p>Professor.</p>",
    council="academic_council",
    collab_post_id=601,
)

# Translate a single post
translation = client.translate_post(source_id=255, target_lang="fr")

# Revalidate the Next.js cache
client.revalidate(path="/about")

# --- GraphQL ---

# Get all translation post IDs for a page
ids = client.get_translation_ids(post_id=5)
# {"en": 5, "it": 12, "es": 14, "fr": 16, "pt": 18, "de": 20}

# Get translation IDs for a project
ids = client.get_translation_ids(post_id=100, post_type="project")

# Get the language of a specific post
lang = client.get_post_language(post_id=12)  # "it"

# Run an arbitrary GraphQL query
data = client.graphql('{ pages(first: 5) { nodes { databaseId title } } }')
```

All methods return the parsed JSON response as a `dict` and raise `requests.HTTPError` on failure. GraphQL methods raise `ValueError` if the response contains GraphQL errors.
