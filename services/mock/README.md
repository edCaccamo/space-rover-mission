# Setup

To use the test mode with mock/rover and mock/board, run:

```docker compose -f docker-compose-test.yml up --build```

`docker-compose-test.yml` points the game service at `mockrover` and `mockboard` through the `io_openliberty_spacerover_ip` and `io_openliberty_gameboard_ip` environment variables, so you do not need to edit `microprofile-config.properties`. To also run Free Roam in this mode, add `-f docker-compose.freeroam.yml`.

To use only the mock *board* with a real rover (for example Free Roam without a game board), use `docker-compose.freeroam.yml` on top of `docker-compose.yml`, which points the game service at `mockboard` the same way. See [`FREE_ROAM.md`](../../FREE_ROAM.md).

# Control Scheme
```
Keyboard control scheme for mock rover: 

arrow up - Forward
arrow down - Backward
arrow left - Left
arrow right - Right

b/B - Capture blue planet
g/G - Capture green planet
p/P - Capture purple planet
y/Y - Capture yellow planet
r/R - Hit asteroid (take damage) 
```
