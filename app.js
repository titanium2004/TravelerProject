// app.js
if (process.env.NODE_ENV !== "production") {
  require("dotenv").config();
}

const express = require("express");
const app = express();
const mongoose = require("mongoose");
const path = require("path");
const methodOverride = require("method-override");
const ejsMate = require("ejs-mate");
const ExpressError = require("./utils/ExpressError.js");
const session = require("express-session");
const MongoStore = require("connect-mongo");
const flash = require("connect-flash");
const passport = require("passport");
const LocalStrategy = require("passport-local");
const User = require("./models/user.js");

// routes (require routers but don't let Stripe initialization inside routes crash app)
const listingRouter = require("./routes/listing.js");
const reviewRouter = require("./routes/review.js");
const userRouter = require("./routes/user.js");
const bookingsRoutes = require("./routes/bookings");         // mounted at /listings/:listingId/bookings
const userBookingsRoutes = require("./routes/userBookings"); // mounted at /bookings (user's bookings)
const stripeWebhook = require("./routes/stripeWebhook");     // mounted at /webhook

// safe Stripe init: only initialize if env var exists
let stripe = null;
if (process.env.STRIPE_SECRET_KEY) {
  try {
    // require here to avoid throwing if key missing
    const Stripe = require("stripe");
    stripe = Stripe(process.env.STRIPE_SECRET_KEY);
    console.log("Stripe initialized.");
  } catch (err) {
    console.error("Stripe initialization failed:", err);
    stripe = null;
  }
} else {
  console.warn("STRIPE_SECRET_KEY not set — Stripe payments will be disabled.");
}

// expose stripe on app.locals so routes can access it via req.app.locals.stripe
app.locals.stripe = stripe;
app.locals.MAP_TOKEN = process.env.MAP_TOKEN || '';


// DB connection (local fallback)
const localUrl = "mongodb://127.0.0.1:27017/wanderlust";
const dbUrl = process.env.ATLASDB_URL || localUrl;

main()
  .then(() => console.log("connected to DB"))
  .catch((err) => console.log("Mongo connection error:", err));

async function main() {
  await mongoose.connect(dbUrl);
}

// session store config
const store = MongoStore.create({
  mongoUrl: dbUrl,
  crypto: {
    secret: process.env.SECRET || "thisshouldbeabettersecret",
  },
  touchAfter: 24 * 3600,
});
store.on("error", (err) => console.log("Error in MONGO SESSION STORE", err));

const sessionOptions = {
  store,
  secret: process.env.SECRET || "thisshouldbeabettersecret",
  resave: false,
  saveUninitialized: true,
  cookie: {
    expires: Date.now() + 7 * 24 * 60 * 60 * 1000,
    maxAge: 7 * 24 * 60 * 60 * 1000,
    httpOnly: true,
  },
};

// view engine + parsing + static
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));
app.use(express.urlencoded({ extended: true }));
app.use(methodOverride("_method"));
app.engine("ejs", ejsMate);
app.use(express.static(path.join(__dirname, "/public")));

app.use(session(sessionOptions));
app.use(flash());

app.use(passport.initialize());
app.use(passport.session());
passport.use(new LocalStrategy(User.authenticate()));
passport.serializeUser(User.serializeUser());
passport.deserializeUser(User.deserializeUser());

// attach handy locals for templates
app.use(async (req, res, next) => {
  try {
    const rawSuccess = req.flash("success") || [];
    const rawError = req.flash("error") || [];

    const validSuccess = rawSuccess
      .map((s) => (typeof s === "string" ? s.trim() : s))
      .filter((s) => s && s.length > 0);

    const validError = rawError
      .map((e) => (typeof e === "string" ? e.trim() : e))
      .filter((e) => e && e.length > 0);

    res.locals.success = validSuccess;
    res.locals.error = validError;

    // fresh currUser with favorites if logged in
    if (req.user) {
      try {
        const freshUser = await User.findById(req.user._id).select("username favorites");
        res.locals.currUser = freshUser;
      } catch (err) {
        console.error("Error fetching fresh user for favorites:", err);
        res.locals.currUser = req.user;
      }
    } else {
      res.locals.currUser = null;
    }

    // pass Stripe availability flag to views (optional)
    res.locals.stripeAvailable = !!app.locals.stripe;

    next();
  } catch (err) {
    next(err);
  }
});

// basic home route
app.get("/", (req, res) => {
  res.render("home");
});

// register routes (order matters: users, listings, reviews, bookings, user bookings, webhook)
app.use("/", userRouter); // user routes (login, signup, dashboard)
app.use("/listings", listingRouter); // listing CRUD + show
// reviews for a listing - keep this after listing router
app.use("/listings/:id/reviews", reviewRouter);

// bookings for a listing (mount under listing)
app.use("/listings/:listingId/bookings", bookingsRoutes);

// user-facing bookings (my bookings)
app.use("/bookings", userBookingsRoutes);

// stripe webhook (must be mounted before body parsers that parse json — this route uses express.raw internally)
app.use("/webhook", stripeWebhook);

// 404 handler (after routes)
app.all(/(.*)/, (req, res, next) => {
  next(new ExpressError(404, "Page Not Found!"));
});

// global error handler
app.use((err, req, res, next) => {
  console.error(err);
  let { statusCode = 500, message = "something went wrong!" } = err;
  res.status(statusCode).render("listings/error", { message });
});

const PORT = process.env.PORT || 8080;
app.listen(PORT, () => {
  console.log(`server has started on port ${PORT}`);
});
