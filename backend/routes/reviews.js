const express = require('express');
const { getDb } = require('../db');
const router = express.Router();

// GET /api/reviews/sentiment-breakdown?city=
router.get('/sentiment-breakdown', async (req, res) => {
    try {
        const city = req.query.city;
        const db = getDb();
        const reviews = db.collection('reviews');

        const matchStage = city ? { $match: { city: new RegExp(`^${city}$`, 'i') } } : { $match: {} };

        const sentiment = await reviews.aggregate([
            matchStage,
            {
                $project: {
                    sentiment: {
                        $switch: {
                            branches: [
                                { case: { $gte: ["$stars", 4] }, then: "Positive" },
                                { case: { $eq: ["$stars", 3] }, then: "Neutral" },
                                { case: { $lte: ["$stars", 2] }, then: "Negative" }
                            ],
                            default: "Unknown"
                        }
                    }
                }
            },
            {
                $group: {
                    _id: "$sentiment",
                    count: { $sum: 1 }
                }
            }
        ]).toArray();

        res.json(sentiment);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// GET /api/reviews/hourly-activity
router.get('/hourly-activity', async (req, res) => {
    try {
        const db = getDb();
        const reviews = db.collection('reviews');

        const activity = await reviews.aggregate([
            {
                $group: {
                    _id: { $hour: "$date" },
                    count: { $sum: 1 }
                }
            },
            { $sort: { _id: 1 } }
        ]).toArray();

        res.json(activity.map(a => ({
            hour: a._id,
            count: a.count
        })));
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// POST /api/reviews
// Demonstrates Create operation and Update Operators ($inc)
router.post('/', async (req, res) => {
    try {
        const { user_id, business_id, stars, text } = req.body;
        if (!user_id || !business_id || !stars) {
            return res.status(400).json({ error: 'Missing required fields' });
        }

        const db = getDb();
        const reviews = db.collection('reviews');
        const businesses = db.collection('businesses');

        const newReview = {
            review_id: require('crypto').randomUUID(),
            user_id,
            business_id,
            stars: parseInt(stars),
            text: text || '',
            useful: 0,
            funny: 0,
            cool: 0,
            date: new Date()
        };

        await reviews.insertOne(newReview);

        // Demonstrate Update Operators ($inc)
        await businesses.updateOne(
            { business_id: business_id },
            { $inc: { review_count: 1 } }
        );

        res.status(201).json(newReview);
    } catch(err) {
        res.status(500).json({ error: err.message });
    }
});

// PUT /api/reviews/:id
// Demonstrates Update operation and Update Operators ($set)
router.put('/:id', async (req, res) => {
    try {
        const reviewId = req.params.id;
        const { text, stars, removeText, usefulMultiplier, clampStars } = req.body;

        const db = getDb();
        const reviews = db.collection('reviews');

        const updateOps = {};
        const setOps = {};

        if (text !== undefined) {
            setOps.text = text;
        }
        if (stars !== undefined) {
            setOps.stars = parseInt(stars, 10);
        }
        if (Object.keys(setOps).length > 0) {
            updateOps.$set = setOps;
        }
        if (removeText) {
            // Demonstrate Update Operator ($unset) to remove the text field when requested
            updateOps.$unset = { text: "" };
        }
        if (usefulMultiplier !== undefined) {
            // Demonstrate Update Operator ($mul) for numeric adjustment
            updateOps.$mul = { useful: parseFloat(usefulMultiplier) };
        }
        if (clampStars !== undefined) {
            // Demonstrate Update Operator ($min) to clamp the stars value if needed
            updateOps.$min = { stars: parseInt(clampStars, 10) };
        }

        if (Object.keys(updateOps).length === 0) {
            return res.status(400).json({ error: 'No valid update operations provided' });
        }

        const result = await reviews.updateOne(
            { review_id: reviewId },
            updateOps
        );

        if (result.matchedCount === 0) {
            return res.status(404).json({ error: 'Review not found' });
        }

        res.json({ message: 'Review updated successfully', updateOperations: updateOps });
    } catch(err) {
        res.status(500).json({ error: err.message });
    }
});

// DELETE /api/reviews/:id
// Demonstrates Delete operation and Update Operators ($inc decrement)
router.delete('/:id', async (req, res) => {
    try {
        const reviewId = req.params.id;
        const db = getDb();
        const reviews = db.collection('reviews');
        const businesses = db.collection('businesses');

        const review = await reviews.findOne({ review_id: reviewId });
        if (!review) {
            return res.status(404).json({ error: 'Review not found' });
        }

        await reviews.deleteOne({ review_id: reviewId });

        // Decrement business review count
        await businesses.updateOne(
            { business_id: review.business_id },
            { $inc: { review_count: -1 } }
        );

        res.json({ message: 'Review deleted successfully' });
    } catch(err) {
        res.status(500).json({ error: err.message });
    }
});

module.exports = router;
