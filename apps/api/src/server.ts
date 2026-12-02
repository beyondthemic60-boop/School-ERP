import { createApp } from './app';
import { env } from './lib/env';

createApp().listen(env.PORT, () => {
  console.log(`SchoolOS API listening on http://localhost:${env.PORT}`);
});
