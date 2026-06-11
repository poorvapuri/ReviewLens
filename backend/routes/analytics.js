const express = require('express');
const { getDb } = require('../db');
const router = express.Router();

// GET /api/analytics/overview
router.get('/overview', async (req, res) => {
    try {
        const db = getDb();
        const businesses = db.collection('businesses');
        const reviews = db.collection('reviews');
        const users = db.collection('users');

        const [businessCount, reviewCount, userCount, avgStarsData] = await Promise.all([
            businesses.countDocuments(),
            reviews.countDocuments(),
            users.countDocuments(),
            businesses.aggregate([{ $group: { _id: null, avgStars: { $avg: "$stars" } } }]).toArray()
        ]);

        res.json({
            businesses: businessCount,
            reviews: reviewCount,
            users: userCount,
            averageStars: avgStarsData.length > 0 ? avgStarsData[0].avgStars : 0
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// GET /api/analytics/trending?days=90
router.get('/trending', async (req, res) => {
    try {
        const days = parseInt(req.query.days) || 90;
        const db = getDb();
        const reviews = db.collection('reviews');

        // Note: For sample data, we might not have 'recent' dates if faker used past(). 
        // We will find the maximum date in the DB to represent 'now'.
        const latestReview = await reviews.find().sort({ date: -1 }).limit(1).toArray();
        const now = latestReview.length > 0 ? new Date(latestReview[0].date) : new Date();

        const recentDate = new Date(now.getTime() - (days * 24 * 60 * 60 * 1000));
        const priorDate = new Date(recentDate.getTime() - (days * 24 * 60 * 60 * 1000));

        const trending = await reviews.aggregate([
            { $match: { date: { $gte: priorDate, $lte: now } } },
            {
                $group: {
                    _id: { business_id: "$business_id", business_name: "$business_name" },
                    recentCount: {
                        $sum: { $cond: [{ $gte: ["$date", recentDate] }, 1, 0] }
                    },
                    priorCount: {
                        $sum: { $cond: [{ $lt: ["$date", recentDate] }, 1, 0] }
                    }
                }
            },
            {
                $addFields: {
                    growth: { $subtract: ["$recentCount", "$priorCount"] }
                }
            },
            {
                $facet: {
                    topTrending: [
                        { $sort: { growth: -1 } },
                        { $limit: 10 }
                    ],
                    topDeclining: [
                        { $sort: { growth: 1 } },
                        { $limit: 10 }
                    ]
                }
            }
        ]).toArray();

        res.json(trending[0]);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// GET /api/analytics/category-breakdown?city=
router.get('/category-breakdown', async (req, res) => {
    try {
        const city = req.query.city;
        const db = getDb();
        const businesses = db.collection('businesses');

        const matchStage = city ? { $match: { city: new RegExp(`^${city}$`, 'i') } } : { $match: {} };

        const breakdown = await businesses.aggregate([
            matchStage,
            { $unwind: "$categories" },
            {
                $group: {
                    _id: "$categories",
                    businessCount: { $sum: 1 },
                    averageStars: { $avg: "$stars" },
                    totalReviews: { $sum: "$review_count" }
                }
            },
            { $sort: { businessCount: -1 } },
            { $limit: 15 }
        ]).toArray();

        res.json(breakdown);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// GET /api/analytics/stars-distribution?city=
router.get('/stars-distribution', async (req, res) => {
    try {
        const city = req.query.city;
        const db = getDb();
        const businesses = db.collection('businesses');

        const matchStage = city ? { $match: { city: new RegExp(`^${city}$`, 'i') } } : { $match: {} };

        const distribution = await businesses.aggregate([
            matchStage,
            {
                $match: {
                    $expr: {
                        $in: [
                            { $type: "$stars" },
                            ["int", "double", "long", "decimal"]
                        ]
                    }
                }
            },
            {
                $bucket: {
                    groupBy: "$stars",
                    boundaries: [1, 2, 3, 4, 5, 6], // Bins: [1,2), [2,3), [3,4), [4,5), [5,6)
                    default: "Other",
                    output: {
                        count: { $sum: 1 },
                        averageReviews: { $avg: "$review_count" }
                    }
                }
            }
        ]).toArray();

        // Map bucket IDs to clearer labels
        const mapped = distribution.map(d => ({
            stars: d._id === 5 ? "5" : `${d._id}-${d._id + 0.9}`,
            count: d.count,
            averageReviews: d.averageReviews
        }));

        res.json(mapped);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// GET /api/analytics/monthly-volume?months=12
router.get('/monthly-volume', async (req, res) => {
    try {
        const monthsStr = req.query.months || 12;
        let months = parseInt(monthsStr);
        if (isNaN(months)) months = 12;

        const db = getDb();
        const reviews = db.collection('reviews');

        const latestReview = await reviews.find().sort({ date: -1 }).limit(1).toArray();
        const now = latestReview.length > 0 ? new Date(latestReview[0].date) : new Date();

        const startDate = new Date(now.getFullYear(), now.getMonth() - months + 1, 1);

        const volume = await reviews.aggregate([
            { $match: { date: { $gte: startDate } } },
            {
                $group: {
                    _id: {
                        year: { $year: "$date" },
                        month: { $month: "$date" }
                    },
                    reviewCount: { $sum: 1 },
                    averageStars: { $avg: "$stars" }
                }
            },
            { $sort: { "_id.year": 1, "_id.month": 1 } }
        ]).toArray();

        const formatted = volume.map(v => {
            const date = new Date(v._id.year, v._id.month - 1);
            return {
                month: date.toLocaleString('default', { month: 'short', year: '2-digit' }),
                reviewCount: v.reviewCount,
                averageStars: v.averageStars
            };
        });

        res.json(formatted);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

module.exports = router;
