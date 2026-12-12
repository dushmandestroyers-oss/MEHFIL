import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  User as FirebaseUser,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  where,
} from 'firebase/firestore';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../lib/firebase';
import { linkDeliveryRiderUid, syncUserOnSignIn } from '../services/firestoreService';
import { BOOTSTRAPPED_OWNER_EMAIL, DeliveryPerson, UserPrivateInfo } from '../types/mehfil';

interface AuthContextValue {
  authReady: boolean;
  user: FirebaseUser | null;
  privateInfo: UserPrivateInfo | null;
  isOwner: boolean;
  deliveryProfile: DeliveryPerson | null;
  authError: string | null;
  signInWithGoogle: () => Promise<FirebaseUser | null>;
  signOutUser: () => Promise<void>;
  refreshUserContext: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<FirebaseUser | null>(null);
  const [privateInfo, setPrivateInfo] = useState<UserPrivateInfo | null>(null);
  const [isOwner, setIsOwner] = useState(false);
  const [deliveryProfile, setDeliveryProfile] = useState<DeliveryPerson | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const loadRoleAndProfile = useCallback(async (firebaseUser: FirebaseUser) => {
    try {
      await syncUserOnSignIn(firebaseUser);

      const privPath = `users/${firebaseUser.uid}/private/info`;
      try {
        const privSnap = await getDoc(doc(db, 'users', firebaseUser.uid, 'private', 'info'));
        if (privSnap.exists()) {
          setPrivateInfo(privSnap.data() as UserPrivateInfo);
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, privPath);
      }

      const emailLower = (firebaseUser.email || '').toLowerCase();
      let ownerMatch =
        firebaseUser.emailVerified && emailLower === BOOTSTRAPPED_OWNER_EMAIL.toLowerCase();

      if (!ownerMatch) {
        try {
          const adminSnap = await getDoc(doc(db, 'admins', firebaseUser.uid));
          if (adminSnap.exists()) ownerMatch = true;
        } catch {
          ownerMatch = false;
        }
      }
      setIsOwner(ownerMatch);

      if (emailLower && firebaseUser.emailVerified) {
        try {
          const dpQuery = query(
            collection(db, 'deliveryPersons'),
            where('email', '==', emailLower),
            limit(5),
          );
          const dpSnap = await getDocs(dpQuery);
          if (!dpSnap.empty) {
            const dpDoc = dpSnap.docs[0].data() as DeliveryPerson;
            setDeliveryProfile(dpDoc);
            if (!dpDoc.uid) {
              await linkDeliveryRiderUid(dpDoc.id, firebaseUser.uid, dpDoc.isAvailable);
            }
          } else {
            setDeliveryProfile(null);
          }
        } catch {
          setDeliveryProfile(null);
        }
      } else {
        setDeliveryProfile(null);
      }
    } catch (err) {
      console.error('Failed to sync user context:', err);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      if (firebaseUser) {
        void loadRoleAndProfile(firebaseUser).finally(() => setAuthReady(true));
      } else {
        setPrivateInfo(null);
        setIsOwner(false);
        setDeliveryProfile(null);
        setAuthReady(true);
      }
    });
    return unsub;
  }, [loadRoleAndProfile]);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      return cred.user;
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Sign-in could not be completed.';
      if (!msg.includes('popup-closed-by-user')) {
        setAuthError(msg);
      }
      return null;
    }
  }, []);

  const signOutUser = useCallback(async () => {
    await signOut(auth);
  }, []);

  const refreshUserContext = useCallback(async () => {
    if (auth.currentUser) {
      await loadRoleAndProfile(auth.currentUser);
    }
  }, [loadRoleAndProfile]);

  return (
    <AuthContext.Provider
      value={{
        authReady,
        user,
        privateInfo,
        isOwner,
        deliveryProfile,
        authError,
        signInWithGoogle,
        signOutUser,
        refreshUserContext,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
