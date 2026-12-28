import { doc, getDoc, increment, setDoc } from 'firebase/firestore';
import { auth, db, isUserAdmin } from './firebase';
import { connectSharedBank } from './bank';

/** The bank's shared copy: one Firestore document per topic under `sharedContent`, for signed-in learners. */
const ref = (id: string) => doc(db!, 'sharedContent', id);

connectSharedBank({
  signedIn: () => Boolean(db && auth?.currentUser),
  isCurator: () => isUserAdmin(auth?.currentUser?.email),
  write: (id, data) => {
    setDoc(ref(id), data, { merge: true }).catch(() => {});
  },
  bump: (id, itemId, field, retire) => {
    setDoc(ref(id), { items: { [itemId]: { [field]: increment(1), ...(retire ? { retired: true } : {}) } } }, { merge: true }).catch(() => {});
  },
  read: async (id) => {
    const snap = await getDoc(ref(id));
    return snap.exists() ? snap.data() : null;
  },
});
