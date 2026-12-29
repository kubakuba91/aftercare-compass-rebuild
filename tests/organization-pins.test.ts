import {test} from "node:test";
import assert from "node:assert/strict";
import {organizationPins} from "../lib/organization-pins";

const base={programName:"Example", slug:"example",type:"continued_care",telehealthMode:null,publicCity:"Richmond",publicState:"VA",publicLatitude:null,publicLongitude:null};
test("prefer supplied public coordinates and keep city fallback pins distinct",()=>{
 const pins=organizationPins([base,{...base,slug:"second"},{...base,slug:"third",publicLatitude:38.8,publicLongitude:-77.05}]);
 assert.deepEqual(pins.map(p=>p.number),[1,2,3]);
 assert.equal(pins[1].selectionHref,"#listing-second");
 assert.notDeepEqual(pins[0].mapLocation,pins[1].mapLocation);
 assert.deepEqual(pins[2].mapLocation,{latitude:38.8,longitude:-77.05,approximate:true});
});
test("virtual and unresolvable locations stay in the list without fabricated pins",()=>{
 const pins=organizationPins([{...base,telehealthMode:"Virtual only"},{...base,publicCity:"Unknown city",publicState:"MD"}]);
 assert.deepEqual(pins.map(p=>p.mapLocation),[null,null]);
});
