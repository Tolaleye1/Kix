import { membersApi } from './client';
import { recovery } from '@wix/identity';
import { wixModule } from '../sdk';

// Caller-permitted operations; the ambient member/visitor identity is preserved.
export async function updateProfileName(memberId: string, firstName: string, lastName: string) {
  return membersApi.updateMember(memberId, { contact: { firstName: firstName.trim(), lastName: lastName.trim() } });
}
export async function sendRecoveryEmail(email: string) {
  return wixModule(recovery).sendRecoveryEmail(email.trim(), {
    redirect: {
      url: new URL('/sign-in', window.location.origin).href,
      clientId: 'e54c2b54-3fbb-4ac7-ad50-b3739e65646f',
    },
  });
}
