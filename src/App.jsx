import { useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
} from 'firebase/firestore';
import { auth, db, googleProvider } from './firebase';

const COLLECTION_NAME = 'demo_items';

function formatTimestamp(ts) {
  if (!ts) return 'pending...';
  if (typeof ts.toDate === 'function') {
    return ts.toDate().toLocaleString();
  }
  return String(ts);
}

export default function App() {
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);

  const [itemText, setItemText] = useState('');
  const [items, setItems] = useState([]);
  const [dbBusy, setDbBusy] = useState(false);
  const [logs, setLogs] = useState([]);

  const addLog = (level, message) => {
    const time = new Date().toLocaleTimeString();
    setLogs((prev) => [{ id: `${Date.now()}-${Math.random()}`, time, level, message }, ...prev].slice(0, 20));
  };

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
      if (currentUser) {
        addLog('info', `Signed in as ${currentUser.email} (${currentUser.uid})`);
      } else {
        addLog('info', 'Auth state: signed out');
      }
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!user) {
      setItems([]);
      return undefined;
    }

    const q = query(collection(db, COLLECTION_NAME), orderBy('createdAt', 'desc'));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const nextItems = snapshot.docs.map((d) => ({
          id: d.id,
          ...d.data(),
        }));
        setItems(nextItems);
        addLog('info', `Firestore synced ${nextItems.length} item(s) from "${COLLECTION_NAME}"`);
      },
      (error) => {
        addLog('error', `Firestore listener error (${error.code || 'unknown'}): ${error.message}`);
      }
    );

    return () => unsubscribe();
  }, [user]);

  const handleSignIn = async () => {
    setAuthBusy(true);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      addLog('success', `Google sign-in succeeded for ${result.user.email}`);
    } catch (error) {
      addLog('error', `Google sign-in failed (${error.code || 'unknown'}): ${error.message}`);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    setAuthBusy(true);
    try {
      await signOut(auth);
      addLog('info', 'Signed out successfully');
    } catch (error) {
      addLog('error', `Sign-out failed (${error.code || 'unknown'}): ${error.message}`);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleAddItem = async (e) => {
    e.preventDefault();
    const trimmed = itemText.trim();
    if (!trimmed || !user) return;

    setDbBusy(true);
    try {
      const docRef = await addDoc(collection(db, COLLECTION_NAME), {
        text: trimmed,
        uid: user.uid,
        authorName: user.displayName || user.email || 'Anonymous',
        createdAt: serverTimestamp(),
      });
      setItemText('');
      addLog('success', `Added Firestore doc ${docRef.id}`);
    } catch (error) {
      addLog('error', `Firestore write failed (${error.code || 'unknown'}): ${error.message}`);
    } finally {
      setDbBusy(false);
    }
  };

  const handleDeleteItem = async (id) => {
    try {
      await deleteDoc(doc(db, COLLECTION_NAME, id));
      addLog('info', `Deleted Firestore doc ${id}`);
    } catch (error) {
      addLog('error', `Firestore delete failed (${error.code || 'unknown'}): ${error.message}`);
    }
  };

  return (
    <main className="container">
      <header className="header">
        <h1>Firebase Auth + Firestore Demo</h1>
        <p className="subtitle">
          Project: <code>{import.meta.env.VITE_FIREBASE_PROJECT_ID || 'not configured'}</code> · Target: <code>ibrezm1.github.io/firebase-demo</code>
        </p>
      </header>

      <section className="card">
        <h2>1. Google Authentication</h2>
        {!authReady ? (
          <p className="muted">Checking auth session...</p>
        ) : user ? (
          <div className="user-row">
            <div className="user-info">
              {user.photoURL && (
                <img className="avatar" src={user.photoURL} alt={user.displayName || 'User'} referrerPolicy="no-referrer" />
              )}
              <div>
                <div className="user-name">{user.displayName || 'Signed-in User'}</div>
                <div className="muted">{user.email}</div>
                <div className="uid">UID: <code>{user.uid}</code></div>
              </div>
            </div>
            <button type="button" className="btn btn-secondary" onClick={handleSignOut} disabled={authBusy}>
              {authBusy ? 'Signing out...' : 'Sign out'}
            </button>
          </div>
        ) : (
          <div className="auth-prompt">
            <p className="muted">Sign in with Google to test Firebase Authentication and unlock Firestore reads/writes.</p>
            <button type="button" className="btn btn-primary" onClick={handleSignIn} disabled={authBusy}>
              {authBusy ? 'Opening popup...' : 'Sign in with Google'}
            </button>
          </div>
        )}
      </section>

      <section className="card">
        <h2>2. Cloud Firestore Test ({COLLECTION_NAME})</h2>
        {!user ? (
          <p className="muted">Sign in above to read and write documents in Firestore.</p>
        ) : (
          <>
            <form className="item-form" onSubmit={handleAddItem}>
              <input
                type="text"
                placeholder="Write a test note to save in Firestore..."
                value={itemText}
                onChange={(e) => setItemText(e.target.value)}
                disabled={dbBusy}
              />
              <button type="submit" className="btn btn-primary" disabled={dbBusy || !itemText.trim()}>
                {dbBusy ? 'Saving...' : 'Add Item'}
              </button>
            </form>

            {items.length === 0 ? (
              <p className="muted">No items yet. Add one above to test Firestore.</p>
            ) : (
              <ul className="item-list">
                {items.map((item) => (
                  <li key={item.id} className="item-row">
                    <div>
                      <div className="item-text">{item.text}</div>
                      <div className="item-meta">
                        by {item.authorName || item.uid} · {formatTimestamp(item.createdAt)}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-danger"
                      onClick={() => handleDeleteItem(item.id)}
                    >
                      Delete
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>

      <section className="card">
        <div className="log-header">
          <h2>3. Event & Diagnostics Log</h2>
          {logs.length > 0 && (
            <button type="button" className="btn btn-link" onClick={() => setLogs([])}>
              Clear
            </button>
          )}
        </div>
        {logs.length === 0 ? (
          <p className="muted">No events recorded yet.</p>
        ) : (
          <ul className="log-list">
            {logs.map((entry) => (
              <li key={entry.id} className={`log-entry log-${entry.level}`}>
                <span className="log-time">{entry.time}</span>
                <span className="log-msg">{entry.message}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
