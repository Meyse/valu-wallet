// QA round 1 (iOS): the Profile menu read "Security, Face ID off" for a phone lock account.
import {securityRowValue} from '../accountList';

describe('Security row value', () => {
  const faceId = {biometry: true, display_name: 'Face ID'};
  it('a phone lock account shows the phone lock, never "Face ID off"', () => {
    expect(securityRowValue({deviceLock: true, biometry: false}, faceId, 'Face ID')).toBe('Phone lock');
    expect(securityRowValue({deviceLock: true}, {biometry: false}, 'fingerprint unlock')).toBe('Phone lock');
  });
  it('a password account is as before', () => {
    expect(securityRowValue({biometry: true}, faceId, 'Face ID')).toBe('Face ID on');
    expect(securityRowValue({biometry: false}, faceId, 'Face ID')).toBe('Face ID off');
    expect(securityRowValue({biometry: false}, {biometry: false}, 'Face ID')).toBeNull();
  });
});
