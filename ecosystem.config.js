module.exports = {
  apps: [
    {
      name: 'job-application-cron',
      script: 'ts-node',
      args: 'src/index.ts --mode=cron',
      cwd: '/Users/nagarjunmallesh/Desktop/projects/startup-ideas/job-application',
      interpreter: 'node',
      interpreter_args: '--require ts-node/register',
      watch: false,
      autorestart: true,
      max_restarts: 5,
      restart_delay: 5000,
      env: {
        NODE_ENV: 'production',
        ...process.env,
        // Inherits HOME, PATH, ANTHROPIC_API_KEY, and .env vars (Notion token, etc)
        // so Claude CLI auth works at cron time
      },
      log_file: '/Users/nagarjunmallesh/Desktop/projects/startup-ideas/job-application/logs/combined.log',
      out_file: '/Users/nagarjunmallesh/Desktop/projects/startup-ideas/job-application/logs/out.log',
      error_file: '/Users/nagarjunmallesh/Desktop/projects/startup-ideas/job-application/logs/error.log',
      time: true,
    },
  ],
};
