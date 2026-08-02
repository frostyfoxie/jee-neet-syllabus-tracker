import { physicsData as jeePhysics } from './physics.js';
import { physicalChemData as jeePhysicalChem } from './physical_chem.js';
import { inorganicChemData as jeeInorganicChem } from './inorganic_chem.js';
import { organicChemData as jeeOrganicChem } from './organic_chem.js';
import { mathsData as jeeMaths } from './maths.js';

import { neetPhysicsData } from './neet_physics.js';
import { neetChemistryData } from './neet_chemistry.js';
import { neetBotanyData } from './neet_botany.js';
import { neetZoologyData } from './neet_zoology.js';

export const SYLLABUS = {
    "JEE": {
        "Physics": jeePhysics,
        "Physical Chemistry": jeePhysicalChem,
        "Inorganic Chemistry": jeeInorganicChem,
        "Organic Chemistry": jeeOrganicChem,
        "Mathematics": jeeMaths
    },
    "NEET": {
        "Physics": neetPhysicsData,
        "Chemistry": neetChemistryData,
        "Botany": neetBotanyData,
        "Zoology": neetZoologyData
    }
};
