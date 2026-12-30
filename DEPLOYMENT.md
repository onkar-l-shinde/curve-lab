# Deployment

**Status: not deployed.** Publishing needs an account owner's sign-in. The container files have not been built locally either, because Docker was not available on the development machine. The CI job `image` builds the container and starts it with a 512 MB limit; check that it passes before deploying.

## Choice of host

Checked in December 2026. Confirm current terms before relying on them.

| Host | Free tier found | Fit |
|---|---|---|
| **Render** | 512 MB RAM, 750 hours a month, sleeps after 15 idle minutes, about 1 minute to wake ([docs](https://render.com/docs/free), [FAQ](https://render.com/docs/faq)) | **Recommended.** Runs the Dockerfile unchanged |
| Railway | $5 credit a month, 0.5 GB RAM per service; some older pages say $1 ([plan](https://docs.railway.com/pricing/free-plan)) | Workable. Service stops when the credit runs out |
| Hugging Face Spaces | Docker Spaces now need a paid plan to create ([docs](https://huggingface.co/docs/hub/en/spaces-overview)) | Not free |
| Vercel | Python functions up to 500 MB unpacked, 2 GB memory ([limits](https://vercel.com/docs/functions/limitations)) | Possible, but needs restructuring: no background refresh, slow cold imports |
| Cloudflare Containers | Needs the $5 a month Workers plan ([pricing](https://developers.cloudflare.com/containers/platform/pricing/)) | Not free |

**Memory.** Driving the main calculations once each, including the PDF, peaked at 350 MB on Windows with `CURVELAB_VALIDATION=cached`. That leaves modest headroom under 512 MB. Several heavy requests at once were not measured.

## Publish on Render

1. Create an empty public GitHub repository. Do not add a README there.
2. In this folder:
   ```bash
   git init -b main
   git add .
   git commit -m "Curve Lab"
   git remote add origin https://github.com/<you>/curve-lab.git
   git push -u origin main
   ```
3. On GitHub, open **Actions** and wait for CI to pass.
4. On Render, choose **New > Blueprint**, connect the repository and apply. `render.yaml` supplies every setting, and no secrets are needed.
5. Open `https://<your-service>.onrender.com/api/health`. It should show `"status":"ok"`.
6. Test the live site:
   ```bash
   CURVELAB_URL=https://<your-service>.onrender.com python -m pytest -o addopts= tests/e2e
   ```
   The production rate limit is 240 requests a minute, so a fast run may need `CURVELAB_RATE_LIMIT_PER_MIN` raised for the test.
7. Put the address in `README.md`.

## Daily data

`refresh-data.yml` commits new data on weekday mornings and evenings, which redeploys the site. It needs **Settings > Actions > General > Workflow permissions > Read and write**. GitHub pauses scheduled workflows in inactive public repositories, so check it occasionally. The running server also refreshes itself, but a free Render instance loses those files when it sleeps.

## Any other container host

```bash
docker build -t curve-lab .
docker run -p 8000:8000 curve-lab
```

The server listens on `$PORT` (default 8000). Settings are listed in `.env.example`. The container trusts forwarded client addresses, so run it behind the host's proxy and not directly on the internet.

## Rollback

Use Render's **Rollback** on an earlier deploy, or revert the commit and push.
