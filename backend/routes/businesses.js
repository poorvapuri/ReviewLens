const express = require('express');
const { getDb } = require('../db');
const router = express.Router();

// GET /api/businesses?city=&category=&minStars=&page=&limit=
router.get('/', async (req, res) => {
    try {
        const { city, category, minStars, minReviews, page = 1, limit = 20 } = req.query;
        const pageNum = parseInt(page, 10);
        const limitNum = parseInt(limit, 10);

        const db = getDb();
        const businesses = db.collection('businesses');

        const query = {};
        const andConditions = [];

        if (city) {
            andConditions.push({ city: new RegExp(`^${city}$`, 'i') });
        }

        if (category) {
            const categoriesList = category.split(',').map(c => c.trim()).filter(c => c);
            if (categoriesList.length > 1) {
                // Use $all for multi-category searches
                andConditions.push({ categories: { $all: categoriesList.map(c => new RegExp(c, 'i')) } });
            } else {
                // Use $elemMatch for flexible array matching against categories
                andConditions.push({ categories: { $elemMatch: { $regex: new RegExp(category, 'i') } } });
            }
        }

        const orConditions = [];
        if (minStars) {
            orConditions.push({ stars: { $gte: parseFloat(minStars) } });
        }
        if (minReviews) {
            orConditions.push({ review_count: { $gte: parseInt(minReviews, 10) } });
        }
        if (orConditions.length > 0) {
            // Use $or for flexible rating or review count filtering
            andConditions.push({ $or: orConditions });
        }

        if (andConditions.length > 0) {
            query.$and = andConditions;
        }

        const skip = (pageNum - 1) * limitNum;

        const results = await businesses.find(query)
            .sort({ stars: -1, review_count: -1 })
            .skip(skip)
            .limit(limitNum)
            .toArray();

        const totalCount = await businesses.countDocuments(query);

        res.json({
            data: results,
            total: totalCount,
            page: pageNum,
            pages: Math.ceil(totalCount / limitNum)
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// GET /api/businesses/open/today
// Demonstrates querying Nested Documents using dot-notation
router.get('/open/today', async (req, res) => {
    try {
        const { limit = 20 } = req.query;
        const limitNum = parseInt(limit, 10);
        const db = getDb();
        const businesses = db.collection('businesses');

        const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
        const today = days[new Date().getDay()];

        // Demonstrate Nested Document Query (e.g. 'hours.Monday')
        const query = {
            [`hours.${today}`]: { $exists: true, $ne: "" }
        };

        const results = await businesses.find(query)
            .limit(limitNum)
            .toArray();

        res.json({
            dayChecked: today,
            data: results
        });
    } catch(err) {
        res.status(500).json({ error: err.message });
    }
});

// GET /api/businesses/:id
router.get('/:id', async (req, res) => {
    try {
        const db = getDb();
        const businesses = db.collection('businesses');
        
        const business = await businesses.findOne({ business_id: req.params.id });
        if (!business) {
            return res.status(404).json({ error: 'Business not found' });
        }
        res.json(business);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// GET /api/businesses/:id/reviews
router.get('/:id/reviews', async (req, res) => {
    try {
        const { page = 1, limit = 10 } = req.query;
        const pageNum = parseInt(page, 10);
        const limitNum = parseInt(limit, 10);

        const db = getDb();
        const reviews = db.collection('reviews');

        const query = { business_id: req.params.id };
        const skip = (pageNum - 1) * limitNum;

        const results = await reviews.find(query)
            .sort({ date: -1 })
            .skip(skip)
            .limit(limitNum)
            .toArray();

        // Also fetch user details for these reviews using lookup
        // We could do this via aggregation or multiple queries since we only have limitNum reviews.
        const userIds = results.map(r => r.user_id);
        const users = await db.collection('users').find({ user_id: { $in: userIds } }).toArray();
        const userMap = {};
        users.forEach(u => userMap[u.user_id] = u);

        const enrichedResults = results.map(r => ({
            ...r,
            user: userMap[r.user_id] || null
        }));

        const totalCount = await reviews.countDocuments(query);

        res.json({
            data: enrichedResults,
            total: totalCount,
            page: pageNum,
            pages: Math.ceil(totalCount / limitNum)
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

module.exports = router;
