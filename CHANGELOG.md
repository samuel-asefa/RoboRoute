# Changelog

## 4.0.0 (2026-12-29)

RoboRoute is rebuilt from the ground up, with a new home at [roboroute.vercel.app](https://roboroute.vercel.app).

### New

- A 3D field and robot, with top, follow and driver views.
- A drivetrain simulation that uses your motors, gearing, wheels, weight and PID gains, and runs LemLib's motion algorithms.
- Checks for walls, goals, the autonomous line, the starting position and the time limit.
- Points and autonomous win point tracking for Override.
- Code for EZ-Template and JAR-Template, next to LemLib.
- Bézier curves, swings, "face this point", and mechanisms that run while the robot moves.
- Alliance partner playback with collision warnings.
- Odometry logs drawn over the plan.
- Share links, pictures and a printable notebook page.
- Offline use after the first visit.
- Phone and tablet layouts, and a dark mode.
- Field coordinate pages, library pages and a guide to planning an auton.

### Changed

- The app moved from `/src/` to `/app/`. Old links still open it.
- Files exported from older versions can be imported, drawings included.

## Earlier versions

See the [releases page](https://github.com/samuel-asefa/RoboRoute/releases).
