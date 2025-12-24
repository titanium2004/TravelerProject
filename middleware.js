const Listing = require("./models/listing");
const Review = require("./models/review");
const ExpressError = require("./utils/ExpressError.js");
const {listingSchema, reviewSchema} = require("./schema.js");

module.exports.isLoggedIn = (req, res, next) => {
    if(!req.isAuthenticated()){
        req.session.redirectUrl = req.originalUrl;
        req.flash("error", "You must be logged in to create listing!");
        return res.redirect("/login");
    }
    next();
};

module.exports.saveRedirectUrl = (req, res, next) => {
    if(req.session.redirectUrl){
        res.locals.redirectUrl = req.session.redirectUrl;
    }   
    next();
};

module.exports.isOwner = async (req, res, next) => {
    const { id } = req.params;
    const listing = await Listing.findById(id);

    // ❌ Case 1: Listing not found
    if (!listing) {
        req.flash("error", "Listing not found!");
        return res.redirect("/listings");
    }

    // ❌ Case 2: Listing has no owner (old listing)
    if (!listing.owner) {
        req.flash("error", "Invalid user! This old listing cannot be modified.");
        return res.redirect(`/listings/${id}`);
    }

    // ❌ Case 3: Current user is not the owner
    if (!listing.owner.equals(res.locals.currUser._id)) {
        req.flash("error", "You do not have permission to edit!");
        return res.redirect(`/listings/${id}`);
    }

    // ✅ Case 4: All good → move to next middleware
    next();
};


module.exports.validateListing = (req, res, next) => {
    if (req.file) {
        req.body.listing.image = { url: req.file.path };
    }

    const { error } = listingSchema.validate(req.body); // only validates form fields
    if (error) {
        const errMsg = error.details.map(el => el.message).join(",");
        throw new ExpressError(400, errMsg);
    } else {
        next();
    }
};



module.exports.validateReview = (req, res, next) => {
    let {error} = reviewSchema.validate(req.body);
    if(error) {
        let errMsg = error.details.map((el) => el.message).join(",");
        throw new ExpressError(400, errMsg);
    }else{
        next();
    }
};

module.exports.isReviewAuthor = async (req, res, next) => {
    const { id, reviewId } = req.params;
    let  review = await Review.findById( reviewId);
    if (!review.author.equals(res.locals.currUser._id)) {
        req.flash("error", "You are not the author of this review!");
        return res.redirect(`/listings/${id}`);
    }   

    next();
};