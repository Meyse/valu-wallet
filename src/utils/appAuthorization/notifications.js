import {AUTHORIZATION_STATUS} from './constants';

const {REVIEW, WAITING, CONFIRMED, EXPIRED} = AUTHORIZATION_STATUS;

const NOTICES = {
  [REVIEW]: ['Ready to continue', 'Asks to connect to your ID'],
  [WAITING]: ['Waiting for confirmation', 'Connects after one block'],
  [CONFIRMED]: ['Ready to continue', 'Connected. Send the answer to the app'],
  [EXPIRED]: ['Needs attention', 'The request expired after a payment'],
};

// The request sheet of the new wallet UI (redesign/requests/registry.js, REQUEST_ROUTE). It gets the job
// only: the signed request can hold a gift, so it never goes into a notice or a route.
const REQUEST_SHEET = 'RedesignRequest';

// A request that expired before anything was paid is over: it leaves by itself.
const isOver = (job, now) =>
  !job.started &&
  (job.status === EXPIRED || (job.status === REVIEW && now >= job.expiryTime * 1000));

// Rebuilt from durable public summaries, independently of dismissible notices.
export const authorizationNotifications = (jobs, accountHash, now = Date.now()) =>
  Object.values(jobs || {})
    .filter(job => job.accountHash === accountHash && NOTICES[job.status] && !isOver(job, now))
    .sort((a, b) => a.createdAt - b.createdAt)
    .map(job => {
      const [statusText, body] = NOTICES[job.status];
      return {
        uid: `app-authorization:${job.id}`,
        kind: 'app-authorization',
        jobId: job.id,
        persistent: true,
        title: ['App authorization', ` — ${statusText}`],
        statusText,
        accessibilityHint: 'Opens this saved authorization request',
        body,
        isActionable: () => true,
        onAction: props =>
          props.navigation.navigate('SignedInStack', {
            screen: REQUEST_SHEET,
            params: {jobId: job.id},
          }),
      };
    });
