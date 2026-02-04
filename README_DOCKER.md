# Running with Docker

## Prerequisites
- Docker
- Docker Compose

## Quick Start
1. Ensure your `.env` file is populated.
2. Run the bot:
   ```bash
   docker-compose up -d
   ```

## Persistence
Database is stored in the `./data` directory on your host machine. This directory is mounted to `/app/data` inside the container.

## Rebuilding
If you make changes to the code, you need to rebuild the image:
```bash
docker-compose up -d --build
```

## Logs
To view logs:
```bash
docker-compose logs -f
```

## Development
For a smoother development experience (hot reload), you might prefer running locally with `npm run dev`.
However, if you want to run purely in Docker, you would need to mount the source code and use a development-specific Dockerfile/target.
For now, this setup is optimized for **running the production build** locally.
