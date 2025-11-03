const express = require('express');
const cors = require('cors');
const axios = require('axios');
const crypto = require('crypto');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
// Attention: Mettez l'URL EXACTE de votre Front-end quand vous la connaîtrez
const allowedOrigins = [
    'http://localhost:5173', // Pour les tests locaux du Front-end
    process.env.FRONTEND_URL // L'URL de votre Front-end déployé
];

app.use(cors({
    origin: (origin, callback) => {
        // Autoriser les requêtes sans origine (comme les applications natives, ou l'IPN de PayTech)
        if (!origin) return callback(null, true); 
        // Vérifier si l'origine est dans la liste autorisée
        if (allowedOrigins.indexOf(origin) === -1) {
            const msg = 'The CORS policy for this site does not allow access from the specified Origin.';
            return callback(new Error(msg), false);
        }
        return callback(null, true);
    }
}));
app.use(express.json()); // Permet de lire le body des requêtes JSON

// --- Variables d'environnement CRUCIALES (Doivent être définies sur Render) ---
const PAYTECH_API_KEY = process.env.PAYTECH_API_KEY; 
const PAYTECH_SECRET_KEY = process.env.PAYTECH_SECRET_KEY; 
// L'URL de votre Back-end sur Render (Sera connue après le déploiement)
const BACKEND_URL = process.env.RENDER_EXTERNAL_URL; 

// --- Fonction de Paiement : Appel sécurisé à PayTech ---
app.post('/api/paytech/request-payment', async (req, res) => {
    console.log("-> Reçu demande de paiement.");

    if (!PAYTECH_API_KEY || !PAYTECH_SECRET_KEY || !BACKEND_URL) {
        return res.status(500).json({ message: 'Clés PayTech ou URL Back-end non configurées.' });
    }

    const { ebookIds, amount, currency, itemName } = req.body;
    const ref_command = `EBH-${Date.now()}`; 
    
    // NOTE : En production, vous devriez enregistrer cette commande dans une BDD ICI !

    try {
        const paytechResponse = await axios.post('https://paytech.sn/api/payment/request', {
            item_name: itemName,
            item_price: amount,
            item_currency: currency,
            ref_command: ref_command,
            command_name: 'Achat Ebook Harbor',
            
            // URLs de retour : Elles doivent pointer vers votre Front-end
            success_url: `${BACKEND_URL}/payment-redirect?status=success&ref=${ref_command}`, 
            cancel_url: `${BACKEND_URL}/payment-redirect?status=cancel&ref=${ref_command}`, 
            // URL IPN : Elle doit pointer vers cette route sécurisée du Back-end
            ipn_url: `${BACKEND_URL}/api/paytech/ipn`, 

        }, {
            headers: {
                'Accept': 'application/json',
                'Content-Type': 'application/json',
                'API_KEY': PAYTECH_API_KEY, 
                'SECRET_KEY': PAYTECH_SECRET_KEY,
            },
        });

        if (paytechResponse.data.success === 1) {
            console.log(`Token PayTech généré: ${paytechResponse.data.token}`);
            return res.status(200).json({ 
                token: paytechResponse.data.token,
                transactionId: ref_command,
            });
        } else {
            console.error('Erreur PayTech (Request):', paytechResponse.data.message);
            return res.status(400).json({ message: paytechResponse.data.message || "Échec de l'initialisation PayTech." });
        }

    } catch (error) {
        console.error("Erreur serveur lors de la demande de paiement:", error.message);
        return res.status(500).json({ message: "Erreur interne du serveur." });
    }
});

// --- Route IPN : Notification de Paiement (CRUCIAL pour la sécurité) ---
app.post('/api/paytech/ipn', async (req, res) => {
    console.log("-> Reçu notification IPN de PayTech.");
    
    const { custom_hash, type_event, ...paytechData } = req.body;

    if (!PAYTECH_SECRET_KEY) {
        console.error("IPN: Secret Key manquante.");
        return res.status(500).send('Configuration serveur manquante.');
    }

    // 1. Vérification de l'Authenticité (Anti-fraude)
    try {
        const dataToHash = JSON.stringify(paytechData);
        const generatedHash = crypto.createHmac('sha256', PAYTECH_SECRET_KEY)
                                    .update(dataToHash)
                                    .digest('hex');

        if (generatedHash !== custom_hash) {
            console.error("IPN: Tentative de fraude détectée, hash invalide.");
            return res.status(403).send('Hash de sécurité invalide.');
        }
        
        // 2. Traitement de la commande sécurisé
        if (type_event === 'payment_success') {
            const refCommand = paytechData.ref_command;
            
            // NOTE : C'EST ICI QUE VOUS METTEZ LA LOGIQUE DE VALIDATION ET DE LIVRAISON
            // (Mettre le statut de la commande à 'paid', envoyer l'email de téléchargement, etc.)
            console.log(`[PAIEMENT CONFIRMÉ] Commande: ${refCommand}. Montant: ${paytechData.amount}.`);
            
        } else if (type_event === 'payment_cancel') {
             console.log(`[PAIEMENT ANNULÉ] Commande: ${paytechData.ref_command}.`);
        }
        
        // Réponse obligatoire à PayTech
        return res.status(200).send('Notification IPN reçue et traitée.');

    } catch (error) {
        console.error("Erreur de traitement IPN:", error);
        return res.status(500).send('Erreur interne du serveur.');
    }
});

// Route de base pour vérifier que le serveur tourne
app.get('/', (req, res) => {
    res.send('Ebook Harbor PayTech Backend is running.');
});

app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
});
