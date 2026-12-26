import { emit } from './setup'

// #region show
emit.info('signup', {
  email: 'ann@example.com',
  password: 'hunter2',
  card: '4242 4242 4242 4242',
  apiKey: 'sk-live-1234567890abcdef',
  plan: 'pro',
})
// #endregion
