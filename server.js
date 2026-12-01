const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const bcrypt = require("bcrypt");
require("dotenv").config();

const app = express();
app.use(express.json());
app.use(cors());

// Connect to MongoDB Atlas
mongoose
  .connect(process.env.MONGODB_URI)
  .then(() => console.log("MONGO DB connected"))
  .catch((err) => console.log(err));

// Database schemas and models
const MoviesSchema = new mongoose.Schema({
  name: String,
  video: String,
  desc: String,
  cast: String,
  genre: String,
  cover: String,
  poster: String,
});

const UserSchema = new mongoose.Schema({
  username: String,
  email: String,
  password: String,
});

const MovieModel = mongoose.model("movies", MoviesSchema);
const UserModel = mongoose.model("users", UserSchema);

// Helper to escape special regex characters in search queries
const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Login user
app.post("/login", async (req, res) => {
  try {
    const { email, password } = req.body;
    const user = await UserModel.findOne({ email });
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }
    const match = await bcrypt.compare(password, user.password);
    if (!match) {
      return res.status(401).json({ message: "Incorrect password" });
    }
    res.json({ message: "Login Successful" });
  } catch (error) {
    res.status(500).json({ message: "Login failed", error });
  }
});

// Signup user
app.post("/signup", async (req, res) => {
  try {
    const { email, password, username } = req.body;
    const hashPassword = await bcrypt.hash(password, 10);
    const user = new UserModel({ username, email, password: hashPassword });
    await user.save();
    res.json({ message: "User added" });
  } catch (error) {
    res.status(500).json({ message: "Signup failed", error });
  }
});

// Simple endpoint returning all movies (used by Home, Series, Trending, Playlist)
app.get("/movies", async (req, res) => {
  try {
    const movies = await MovieModel.find();
    res.json(movies);
  } catch (error) {
    res.status(500).json({ success: false, message: "Failed to fetch movies" });
  }
});

// Paginated, filtered, and sorted movies listing
app.get("/api/movies", async (req, res) => {
  try {
    const page = Number.parseInt(req.query.page, 10) || 1;
    const limit = Math.min(50, Number.parseInt(req.query.limit, 10) || 12);
    const genre = (req.query.genre || "").trim();
    const sort = (req.query.sort || "latest").toLowerCase();

    if (page < 1 || limit < 1) {
      return res.status(400).json({ success: false, message: "Invalid pagination parameters" });
    }

    const filter = {};
    if (genre && genre.toLowerCase() !== "all") {
      filter.genre = { $regex: new RegExp(escapeRegex(genre), "i") };
    }

    const sortOptions = {
      latest: { releaseYear: -1, year: -1, _id: -1 },
      oldest: { releaseYear: 1, year: 1, _id: 1 },
      rating: { rating: -1, _id: -1 },
    };

    const [totalResults, movies, rawGenres] = await Promise.all([
      MovieModel.countDocuments(filter),
      MovieModel.find(filter)
        .sort(sortOptions[sort] || sortOptions.latest)
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      MovieModel.distinct("genre"),
    ]);

    const genres = [];
    rawGenres.forEach((entry) => {
      if (typeof entry === "string") {
        entry.split(/[\s,]+/).forEach((word) => {
          const clean = word.trim();
          if (clean && !genres.includes(clean)) genres.push(clean);
        });
      }
    });

    res.json({
      success: true,
      totalResults,
      currentPage: page,
      totalPages: Math.ceil(totalResults / limit),
      genres,
      movies,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: "Server error while fetching movies" });
  }
});

// Search movies by title
app.get(["/movies/search", "/api/movies/search"], async (req, res) => {
  try {
    const query = (req.query.q || "").trim();
    const page = Number.parseInt(req.query.page, 10) || 1;
    const limit = Math.min(50, Number.parseInt(req.query.limit, 10) || 12);

    if (!query) {
      return res.json({ success: true, totalResults: 0, currentPage: 1, totalPages: 0, movies: [] });
    }

    const filter = { name: { $regex: new RegExp(escapeRegex(query), "i") } };
    const [totalResults, movies] = await Promise.all([
      MovieModel.countDocuments(filter),
      MovieModel.find(filter)
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
    ]);

    res.json({
      success: true,
      totalResults,
      currentPage: page,
      totalPages: Math.ceil(totalResults / limit),
      movies,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: "Server error while searching movies" });
  }
});

// Get related movies by genre (excluding current movie)
app.get("/api/movies/:id/related", async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid movie ID" });
    }

    const currentMovie = await MovieModel.findById(req.params.id, { genre: 1 }).lean();
    if (!currentMovie) {
      return res.status(404).json({ success: false, message: "Movie not found" });
    }

    const genreWords = (currentMovie.genre || "")
      .split(/[\s,]+/)
      .map((g) => g.trim())
      .filter(Boolean);

    const filter = { _id: { $ne: currentMovie._id } };
    if (genreWords.length > 0) {
      filter.$or = genreWords.map((word) => ({
        genre: { $regex: new RegExp(escapeRegex(word), "i") },
      }));
    }

    const movies = await MovieModel.find(filter).sort({ _id: -1 }).limit(6).lean();
    res.json({ success: true, movies });
  } catch (error) {
    res.status(500).json({ success: false, message: "Server error while fetching related movies" });
  }
});

// Get single movie by ID
app.get("/api/movies/:id", async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid movie ID" });
    }

    const movie = await MovieModel.findById(req.params.id).lean();
    if (!movie) {
      return res.status(404).json({ success: false, message: "Movie not found" });
    }

    res.json({ success: true, movie });
  } catch (error) {
    res.status(500).json({ success: false, message: "Server error while fetching movie details" });
  }
});

// Health check
app.get("/test", (req, res) => {
  res.send("Test OK");
});

app.listen(5000, () => {
  console.log("Port running at 5000");
});
