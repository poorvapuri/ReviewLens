const express = require('express');
const { getDb } = require('../db');
const router = express.Router();

// GET /api/geo/nearby?lat=&lng=&radius=&category=&minStars=
router.get('/nearby', async (req, res) => {
    try {
        const { lat, lng, radius = 5000, category, minStars } = req.query;
        
        if (!lat || !lng) {
            return res.status(400).json({ error: "lat and lng are required parameters" });
        }

        const db = getDb();
        const businesses = db.collection('businesses');

        const query = {
            location: {
                $nearSphere: {
                    $geometry: {
                        type: "Point",
                        coordinates: [parseFloat(lng), parseFloat(lat)] // GeoJSON is [lng, lat]
                    },
                    $maxDistance: parseInt(radius, 10) // Search radius in meters
                }
            }
        };

        if (category) {
            query.categories = new RegExp(category, 'i');
        }
        
        if (minStars) {
            query.stars = { $gte: parseFloat(minStars) };
        }

        // Limit to top 50 nearby businesses for performance
        const results = await businesses.find(query).limit(50).toArray();

        res.json({
            data: results,
            queryExecuted: query // Send back query for transparency/preview frontend feature
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// GET /api/geo/cities
router.get('/cities', async (req, res) => {
    try {
        const db = getDb();
        const businesses = db.collection('businesses');

        const cities = await businesses.aggregate([
            {
                $group: {
                    _id: "$city",
                    businessCount: { $sum: 1 },
                    averageStars: { $avg: "$stars" }
                }
            },
            { $sort: { businessCount: -1 } },
            { $limit: 20 }
        ]).toArray();

        const formatted = cities.map(c => ({
            city: c._id,
            businessCount: c.businessCount,
            averageStars: c.averageStars
        }));

        res.json(formatted);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

module.exports = router;
