const { MongoClient } = require('mongodb');

const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017';
const dbName = process.env.DB_NAME || 'reviewlens';

let client;
let db;

async function connectToDatabase() {
    if (!client) {
        client = new MongoClient(uri);
        await client.connect();
        db = client.db(dbName);
        console.log('Successfully connected to MongoDB.');
    }
    return db;
}

function getDb() {
    if (!db) {
        throw new Error('Database not connected! Call connectToDatabase first.');
    }
    return db;
}

module.exports = {
    connectToDatabase,
    getDb
};
