# Deployment

The site is plain files on GitHub Pages. There is no server: calculations run in the visitor's browser.

## How it is published

`.github/workflows/site.yml` builds, tests and publishes the site after every push to `main` and after every data refresh. If a test fails, the previous version stays up.

`refresh-data.yml` collects Treasury and Federal Reserve data on weekday mornings and evenings. It needs **Settings > Actions > General > Workflow permissions > Read and write**. GitHub pauses scheduled workflows in inactive public repositories, so check it occasionally.

## Preview before publishing

```bash
python -m scripts.build_site
python -m scripts.build_site --serve 8100      # http://127.0.0.1:8100
CURVELAB_URL=http://127.0.0.1:8100 CURVELAB_STATIC_SITE=1 python -m pytest -o addopts= tests/e2e
```

The first build downloads the browser version of Python and its libraries into `.tools/engine`. Each file is checked against a recorded hash.

## Domain

In **Settings > Pages**, set **Source** to GitHub Actions and **Custom domain** to the domain. The site must sit at the root of a domain, not under `/curve-lab/`. DNS records:

| Type | Host | Answer |
|---|---|---|
| A | (empty) | 185.199.108.153 |
| A | (empty) | 185.199.109.153 |
| A | (empty) | 185.199.110.153 |
| A | (empty) | 185.199.111.153 |
| CNAME | www | `<user>.github.io` |

Turn on **Enforce HTTPS** once GitHub has issued the certificate.

## Another file host

Upload the `site/` folder. Nothing in it depends on GitHub. The largest file is 14 MB and the folder is about 57 MB.

## With a server instead

The Dockerfile runs the FastAPI version, which calculates on the server: `docker compose up --build`. Settings are listed in `.env.example`. The container trusts forwarded client addresses, so run it behind a proxy and not directly on the internet.

## Rollback

Revert the commit and push.
