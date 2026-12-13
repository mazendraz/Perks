-- Five colourful illustrated card editions (burger, pizza, nails, coffee pop, carnival)
-- and three new stamp symbols (burger, pizza slice, nail polish).
ALTER TABLE merchants DROP CONSTRAINT merchants_template_check;
ALTER TABLE merchants ADD CONSTRAINT merchants_template_check CHECK(template IN ('classic','minimal','bold','noir','editorial','botanical','ticket','mosaic','aurora','cafe','espresso','restaurant','bistro','barber','grooming','latte','roastery','carwash','detailing','confetti','waves','chalkboard','grill','vintage','foam','logomark','cowork','studio','gym','pulse','salon','spa','bakery','sweets','burger','pizza','nails','coffeepop','carnival'));
ALTER TABLE merchants DROP CONSTRAINT merchants_stamp_icon_check;
ALTER TABLE merchants ADD CONSTRAINT merchants_stamp_icon_check CHECK(stamp_icon IN ('check','star','heart','coffee','utensils','scissors','crown','flame','car','drop','bean','laptop','dumbbell','sparkle','cupcake','burger','pizza','polish'));
