+        const tr = /صاعد/.test(o.trend) ? '<i class="fa-solid fa-arrow-trend-up emi"></i> صاعد' : /هابط/.test(o.trend) ? '<i class="fa-solid fa-arrow-trend-down emi"></i> هابط' : /ثابت/.test(o.trend) ? '<i class="fa-solid fa-arrow-right emi"></i> ثابت' : '';
         let h = '<div class="jxc"><div class="jxt">' + (lv ? '<span class="lv ' + cls + '">' + E(lv) + '</span>' : '') + (tr ? '<span class="tr">' + tr + '</span>' : '') + '</div>';
         if (o.headline) h += '<h3>' + E(o.headline) + '</h3>';
         if (o.summary) h += '<p class="sm">' + E(o.summary) + '</p>';
