import {SIGN_OUT, SET_ATTESTATION_DATA, ACCOUNT_CLOSED } from '../utils/constants/storeType';

export const attestation = (
  state = {
    attestations: null
  },
  action,
) => {
  switch (action.type) {
    case SET_ATTESTATION_DATA:
      return action.data;
    case SIGN_OUT:
    case ACCOUNT_CLOSED:
      return {
        attestations: null
      };
    default:
      return state;
  }
};
