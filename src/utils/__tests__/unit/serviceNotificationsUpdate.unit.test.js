// The refresh of the VerusID notices gives the reducers a payload with its channel (before: none, and the services reducer
// threw "Cannot read property 'channel' of undefined" in each refresh, which then counted as failed).
jest.mock('../../../actions/actions/services/dispatchers/verusid/verusid', () => ({checkVerusIdNotificationsForUpdates: jest.fn(async () => {})}));
jest.mock('../../../actions/actions/services/dispatchers/verusid/registration', () => ({refreshRegistrationJobs: jest.fn(async () => {})}));

import {updateServiceNotifications} from '../../../actions/actions/services/dispatchers/UpdateServiceNotifications';
import {services} from '../../../reducers/services';
import {VERUSID} from '../../constants/intervalConstants';
import {SET_SERVICE_NOTIFICATIONS} from '../../constants/storeType';

it('ends as a success that the services reducer can read', async () => {
  const types = [];
  const dispatch = action => {
    types.push(action.type);
    services(undefined, action);
  };
  const state = {authentication: {activeAccount: {accountHash: 'a'}, sessionEpoch: 1}, channelStore_verusid: {}};
  await expect(updateServiceNotifications(state, dispatch, [VERUSID])).resolves.toBe(true);
  expect(types).toContain(SET_SERVICE_NOTIFICATIONS);
});
