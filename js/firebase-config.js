import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js';
import { getFirestore } from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js';

const firebaseConfig = {
    apiKey: "AIzaSyCL6W4ZzDp7S_xBhFn6AFRSkhUjeK6JKoU",
    authDomain: "tower-58d5c.firebaseapp.com",
    projectId: "tower-58d5c",
    storageBucket: "tower-58d5c.firebasestorage.app",
    messagingSenderId: "253922106102",
    appId: "1:253922106102:web:79141c0bee2d4cbdadead7",
    measurementId: "G-95Z96J93ZN"
};

export const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);