import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

const firebaseConfig = {
  apiKey: "AIzaSyD02IXEmFynf5TJiM0SNFK_nRjp9rhKtCU",
  authDomain: "frozone-mart.firebaseapp.com",
  projectId: "frozone-mart",
  storageBucket: "frozone-mart.firebasestorage.app",
  messagingSenderId: "668084992820",
  appId: "1:668084992820:web:88334229a9a247b0d9c361"
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
export const auth = getAuth(app);