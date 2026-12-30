# Tasks

## Needs the owner
- [ ] Choose a licence and add `LICENSE` (without one, others have no right to reuse the code)
- [ ] Create the GitHub repository and push (steps in DEPLOYMENT.md)
- [ ] Confirm CI passes, especially the `image` job: the container has never been built
- [ ] Connect the repository to Render and apply `render.yaml`
- [ ] Run the browser tests against the public address, then add it to README.md and docs/LAUNCH.md

## Done
- [x] Data ingestion, validation, provenance and refresh
- [x] Curves, pricing, portfolio risk, reverse stress, historical tools, PCA, optimization, forward research, validation
- [x] All eleven pages, two display modes, two themes, phone layout, exports, PDF report
- [x] Backend, frontend and browser tests
- [x] Container, hosting and CI files (written, not yet run)
- [x] Documentation, case studies, launch material

## Ideas
- [ ] Actual auctioned securities from Fiscal Data
- [ ] TIPS and real yields
- [ ] Treasury futures hedging with cheapest-to-deliver
- [ ] Regime-dependent covariance
- [ ] Load test with simultaneous users
