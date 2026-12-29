// The Home rows of the connect requests that are open: to approve, on their way, or approved and not told to
// the app yet. The sheet keeps nothing of such a request (types/connectApp.js, `secret`), so these rows come from
// the summaries that the engine publishes (utils/appAuthorization/jobs.js), after a restart too.
import {useEffect, useMemo, useState} from 'react';
import {useSelector} from 'react-redux';
import {AUTHORIZATION_STATUS as STATUS} from '../../utils/appAuthorization/constants';
import {authorizationNotifications} from '../../utils/appAuthorization/notifications';
import {useIdentityNamesOn} from '../credentials/identityNames';

// [{key, jobId, kind, title, body, receivedAt, open(navigation), close}], newest first. close: 'dismiss' (nothing
// is lost), 'ask' (the app would not get its answer: Home asks first), or null (a sent approval cannot stop).
export function useConnectRows() {
  const accountHash = useSelector(state => state.authentication.activeAccount?.accountHash ?? null);
  const jobs = useSelector(state => state.channelStore_verusid?.authorizationJobs ?? null);
  // The clock moves at the next end of an open request: it then leaves by itself.
  const [now, setNow] = useState(() => Date.now());
  const list = useMemo(() => authorizationNotifications(jobs, accountHash, Math.max(now, Date.now())), [jobs, accountHash, now]);
  const next = Math.min(...list.map(n => (jobs[n.jobId].status === STATUS.REVIEW && !jobs[n.jobId].started ? jobs[n.jobId].expiryTime * 1000 : Infinity)));
  useEffect(() => {
    if (!Number.isFinite(next)) return undefined;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(Math.max(next - Date.now(), 0) + 1, 2 ** 31 - 1));
    return () => clearTimeout(timer);
  }, [next, now]);
  const nameOf = useIdentityNamesOn(list.map(n => ({iAddress: jobs[n.jobId].delegateId, systemId: jobs[n.jobId].systemId})));
  return list
    .map(n => {
      const job = jobs[n.jobId];
      const name = nameOf(job.delegateId, job.systemId);
      return {
        key: n.uid,
        jobId: n.jobId,
        kind: 'connectApp',
        // The address until the name is known.
        title: name === job.delegateId ? `App ${name.slice(0, 5)}…${name.slice(-4)}` : name,
        body: n.body,
        receivedAt: job.createdAt,
        open: navigation => n.onAction({navigation}),
        close: job.status === STATUS.WAITING ? null : job.status === STATUS.CONFIRMED ? 'ask' : 'dismiss',
      };
    })
    .reverse();
}

// Stops the request in this wallet: nothing goes to the app. An approval that is on the network stays.
export async function stopConnect(jobId) {
  const {captureAuthorizationContext} = require('../../utils/appAuthorization/jobs');
  await require('../../utils/appAuthorization/workflow').cancelAuthorization(jobId, captureAuthorizationContext());
}
