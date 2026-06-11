const fs = require('fs');
const readline = require('readline');
const path = require('path');
const { MongoClient } = require('mongodb');

const uri = 'mongodb://127.0.0.1:27017';
const dbName = 'reviewlens';

// Make sure these match the actual names inside the unzipped archive
const DATA_DIR = 'C:\\Users\\DELL\\Downloads\\archive (30)';
const BATCH_SIZE = 1000;

async function processFile(filePath, processLineFn, colName, limit = 20000) {
    if (!fs.existsSync(filePath)) {
        console.warn(`File not found: ${filePath}, skipping...`);
        return;
    }
    
    console.log(`Processing ${colName} from ${filePath}...`);
    const fileStream = fs.createReadStream(filePath);
    const rl = readline.createInterface({
        input: fileStream,
        crlfDelay: Infinity
    });

    let batch = [];
    let LIMIT = limit;
    let count = 0;

    for await (const line of rl) {
        if (count >= LIMIT) break;

        if (!line.trim()) continue;

        try {
            const data = JSON.parse(line);
            const transformed = processLineFn(data);
            if (transformed) {
                batch.push(transformed);
                count++;
            }
        } catch (err) {
            console.error('Error parsing line:', err.message);
        }

        if (batch.length >= BATCH_SIZE) {
            await doInsert(colName, batch);
            batch = [];
        }
    }

    if (batch.length > 0) {
        await doInsert(colName, batch);
        count += batch.length;
    }
    console.log(`Finished ${colName}: Total inserted ${count}`);
}

let client;
let db;
let businessMap = new Map(); // Store business_id -> { city, name }

async function doInsert(colName, docs) {
    try {
        await db.collection(colName).insertMany(docs, { ordered: false });
    } catch (err) {
        // Ignore duplicate key errors if resuming
        if (err.code !== 11000) {
            console.error(`Error inserting into ${colName}:`, err.message);
        }
    }
}

async function runImport() {
    client = new MongoClient(uri);

    try {
        await client.connect();
        db = client.db(dbName);
        console.log('Connected to target DB.');

        // 1. Process Businesses
        await processFile(
            path.join(DATA_DIR, 'yelp_academic_dataset_business.json'),
            (data) => {
                const doc = {
                    business_id: data.business_id,
                    name: data.name,
                    address: data.address,
                    city: data.city,
                    state: data.state,
                    postal_code: data.postal_code,
                    location: {
                        type: 'Point',
                        coordinates: [data.longitude, data.latitude] // GeoJSON [lng, lat]
                    },
                    stars: data.stars,
                    review_count: data.review_count,
                    is_open: data.is_open,
                    attributes: data.attributes || {},
                    categories: data.categories ? data.categories.split(',').map(c => c.trim()) : [],
                    hours: data.hours || {}
                };
                
                // Store in map for reviews
                businessMap.set(data.business_id, { city: data.city, name: data.name });
                return doc;
            },
            'businesses',
            10000
        );

        // 2. Process Users
        await processFile(
            path.join(DATA_DIR, 'yelp_academic_dataset_user.json'),
            (data) => ({
                user_id: data.user_id,
                name: data.name,
                review_count: data.review_count,
                useful: data.useful,
                funny: data.funny,
                cool: data.cool,
                elite: data.elite,
                friends: data.friends,
                fans: data.fans,
                average_stars: data.average_stars,
                yelping_since: data.yelping_since
            }),
            'users',
            5000
        );

        // 3. Process Reviews
        await processFile(
            path.join(DATA_DIR, 'yelp_academic_dataset_review.json'),
            (data) => {
                const bInfo = businessMap.get(data.business_id) || { city: 'Unknown', name: 'Unknown' };
                return {
                    review_id: data.review_id,
                    user_id: data.user_id,
                    business_id: data.business_id,
                    stars: data.stars,
                    useful: data.useful,
                    funny: data.funny,
                    cool: data.cool,
                    text: data.text,
                    date: new Date(data.date), // Store as proper date
                    city: bInfo.city,          // Denormalized
                    business_name: bInfo.name  // Denormalized
                };
            },
            'reviews',
            20000
        );

        console.log('Import completed successfully!');
    } catch (err) {
        console.error(err);
    } finally {
        await client.close();
    }
}

// To run this, uncomment the line below. 
 runImport();
console.log('Import script ready. To execute the real dataset import, uncomment runImport() in the script and run it.');
