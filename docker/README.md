# Test image

Builds FreeTube and serves its window in your browser through noVNC.

```bash
docker build -f docker/Dockerfile -t freetube-lounge-test .
docker run --rm -p 6080:6080 -v freetube-config:/home/ft/.config freetube-lounge-test
```

Open http://localhost:6080/vnc.html, click Connect, then Settings → Link with TV code.
The named volume keeps the screen id, so phones stay linked between runs.
Container output (including `[lounge]` log lines) appears in the `docker run` terminal.
