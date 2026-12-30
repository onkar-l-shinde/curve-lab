"""Curve Lab backend. One BLAS thread per process: matrices here are small, and extra threads only
compete with each other when requests (or test files) run side by side."""
import os

for _v in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS"):
    os.environ.setdefault(_v, "1")
