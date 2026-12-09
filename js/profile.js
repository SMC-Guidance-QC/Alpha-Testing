"use strict";
window.SMC = window.SMC || {};
SMC.profile = (function () {
    var animals = [
        { id: 'cat', label: 'Cat', icon: '🐱' }, { id: 'dog', label: 'Dog', icon: '🐶' },
        { id: 'panda', label: 'Panda', icon: '🐼' }, { id: 'fox', label: 'Fox', icon: '🦊' },
        { id: 'rabbit', label: 'Rabbit', icon: '🐰' }, { id: 'bear', label: 'Bear', icon: '🐻' },
        { id: 'koala', label: 'Koala', icon: '🐨' }, { id: 'frog', label: 'Frog', icon: '🐸' }
    ];
    var user = null, draft = null, loading = false, saving = false, processing = false, error = '', notice = '', generation = 0;
    var profileTab = 'mine', people = null, peopleLoading = false, peopleError = '';
    function esc(value) { return SMC.ui.esc(value == null ? '' : String(value)); }
    function animal(value) { return animals.find(function (a) { return value === 'animal:' + a.id; }); }
    function imageSrc(value) { return /^data:image\/(jpeg|png|webp);base64,[a-z0-9+/=]+$/i.test(value || '') ? value : ''; }
    function photoMarkup(value, large, fallbackName) {
        var a = animal(value), src = imageSrc(value);
        if (a) return '<span class="profile-animal ' + (large ? 'profile-animal-large' : '') + '" aria-label="' + esc(a.label) + ' avatar" role="img">' + a.icon + '</span>';
        if (src) return '<img src="' + esc(src) + '" alt="Profile photo">';
        return '<span class="profile-initial">' + esc((fallbackName || (user && user.name) || '?').charAt(0).toUpperCase()) + '</span>';
    }
    function updateNav(value) {
        ['sbAv', 'pmAv'].forEach(function (id) { var el = document.getElementById(id); if (el) { var hasPhoto = !!user && !!(animal(value) || imageSrc(value)); if (hasPhoto) el.innerHTML = photoMarkup(value, false); else el.textContent = user ? (user.name || '?').charAt(0).toUpperCase() : '?'; el.classList.toggle('profile-nav-avatar', hasPhoto); } });
    }
    function visible() { var el = document.getElementById('profileView'); return !!el && el.style.display !== 'none'; }
    function redraw() { if (visible()) render(); }
    function fetchProfile() {
        if (!user || loading) return;
        var request = generation; loading = true; error = ''; redraw();
        SMC.api.getProfile().then(function (res) {
            if (request !== generation) return;
            if (!res || !res.profile || !Object.prototype.hasOwnProperty.call(res.profile, 'cover')) {
                throw new Error('The profile update is not installed on the server yet. Ask an administrator to update and redeploy the Apps Script backend.');
            }
            var p = res.profile;
            draft = { name: p.name || '', role: p.role || '', notes: p.notes || '', photo: p.photo || '', cover: p.cover || '' };
            loading = false; error = ''; updateNav(draft.photo); redraw();
        }).catch(function (e) { if (request !== generation) return; loading = false; error = (e && e.message) || 'Could not load your profile.'; redraw(); });
    }
    function tabBar() {
        return '<div class="profile-tabs" aria-label="Profile sections"><button type="button" id="myProfileTab" aria-pressed="' + (profileTab === 'mine') + '">My profile</button><button type="button" id="peopleTab" aria-pressed="' + (profileTab === 'people') + '">Other users</button></div>';
    }
    function bindTabs() {
        document.getElementById('myProfileTab').onclick = function () { profileTab = 'mine'; render(); };
        document.getElementById('peopleTab').onclick = function () { profileTab = 'people'; render(); };
    }
    function loadPeople() {
        if (!user || peopleLoading) return;
        var request = generation; peopleLoading = true; peopleError = ''; redraw();
        SMC.api.listPublicProfiles().then(function (rows) {
            if (request !== generation) return;
            if (!Array.isArray(rows)) throw new Error('Could not load the directory.');
            people = rows.map(function (p) { return { name: String(p.name || 'User').slice(0, 120), role: String(p.role || '').slice(0, 120), photo: String(p.photo || ''), cover: String(p.cover || '') }; });
            peopleLoading = false; redraw();
        }).catch(function (e) { if (request !== generation) return; peopleLoading = false; peopleError = (e && e.message) || 'Could not load the directory.'; redraw(); });
    }
    function renderPeople(host) {
        var cards = (people || []).map(function (p, i) {
            return '<button class="directory-card" type="button" data-person="' + i + '"><span class="directory-avatar">' + photoMarkup(p.photo, false, p.name) + '</span><span class="directory-info"><strong>' + esc(p.name) + '</strong><small>' + esc(p.role || 'Guidance Office') + '</small></span><span class="directory-arrow" aria-hidden="true">→</span></button>';
        }).join('');
        var content = peopleLoading ? '<p class="directory-empty" role="status">Loading other users…</p>' : peopleError ? '<div class="directory-empty" role="status">' + esc(peopleError) + ' <button type="button" class="profile-secondary" id="peopleRetry">Try again</button></div>' : cards ? '<div class="directory-grid">' + cards + '</div>' : '<p class="directory-empty">No other users found.</p>';
        host.innerHTML = tabBar() + '<section class="directory-shell"><div class="directory-heading"><div><h2>Other users</h2><p>View the profiles of other signed-in account holders.</p></div><button type="button" class="profile-secondary" id="peopleRefresh"' + (peopleLoading ? ' disabled' : '') + '>Refresh</button></div>' + content + '</section>' +
            '<dialog class="directory-dialog" id="personDialog" aria-labelledby="personName"><button type="button" class="directory-close" id="personClose" aria-label="Close profile">×</button><div id="personDetail"></div></dialog>';
        bindTabs(); document.getElementById('peopleRefresh').onclick = loadPeople;
        var retry = document.getElementById('peopleRetry'); if (retry) retry.onclick = loadPeople;
        host.querySelectorAll('[data-person]').forEach(function (button) { button.onclick = function () {
            var person = people[Number(button.getAttribute('data-person'))]; if (!person) return;
            var cover = imageSrc(person.cover);
            document.getElementById('personDetail').innerHTML = '<div class="person-cover">' + (cover ? '<img src="' + esc(cover) + '" alt="">' : '<div class="profile-cover-default"></div>') + '</div><div class="person-summary"><div class="profile-avatar">' + photoMarkup(person.photo, true, person.name) + '</div><div><h2 id="personName">' + esc(person.name) + '</h2><p>' + esc(person.role || 'Guidance Office') + '</p></div></div>';
            document.getElementById('personDialog').showModal();
        }; });
        document.getElementById('personClose').onclick = function () { document.getElementById('personDialog').close(); };
        if (people === null && !peopleLoading && !peopleError) loadPeople();
    }
    function compress(file, maxWidth) {
        return new Promise(function (resolve, reject) {
            if (!/^image\/(jpeg|png|webp)$/i.test(file.type) || file.size > 8 * 1024 * 1024) { reject(new Error('Choose a JPG, PNG or WebP image under 8 MB.')); return; }
            var url = URL.createObjectURL(file), img = new Image();
            img.onload = function () {
                try {
                    var scale = Math.min(1, maxWidth / Math.max(img.width, img.height)), quality = .78, output = '';
                    for (var attempt = 0; attempt < 15; attempt++) {
                        var canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.round(img.width * scale)); canvas.height = Math.max(1, Math.round(img.height * scale));
                        var ctx = canvas.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                        output = canvas.toDataURL('image/jpeg', quality);
                        if (output.length <= 46000) break;
                        if (quality > .48) quality -= .1; else { scale *= .8; quality = .72; }
                    }
                    URL.revokeObjectURL(url);
                    if (output.length > 46000) reject(new Error('The image is too large. Try a different photo.')); else resolve(output);
                } catch (e) { URL.revokeObjectURL(url); reject(new Error('Could not process that image.')); }
            };
            img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('Could not read that image.')); };
            img.src = url;
        });
    }
    function render() {
        var host = document.getElementById('profileView'); if (!host || !user) return;
        if (loading || !draft) {
            host.innerHTML = '<section class="profile-state" role="status">' + (loading ? 'Loading your profile…' : '<strong>Profile unavailable</strong><p>' + esc(error || 'Please try again.') + '</p><button class="profile-secondary" type="button" id="profileRetry">Try again</button>') + '</section>';
            var retry = document.getElementById('profileRetry'); if (retry) retry.onclick = fetchProfile;
            return;
        }
        if (profileTab === 'people') { renderPeople(host); return; }
        var cover = imageSrc(draft.cover), a = animal(draft.photo), busy = saving || processing;
        var choices = animals.map(function (pet) { var selected = a && a.id === pet.id; return '<button type="button" class="profile-choice' + (selected ? ' is-selected' : '') + '" data-animal="' + pet.id + '" aria-pressed="' + (!!selected) + '"><span class="profile-animal" aria-hidden="true">' + pet.icon + '</span><span>' + pet.label + '</span></button>'; }).join('');
        host.innerHTML = tabBar() + '<section class="profile-shell">' +
            '<div class="profile-cover">' + (cover ? '<img src="' + esc(cover) + '" alt="">' : '<div class="profile-cover-default"></div>') + '<span class="profile-cover-label">MY PROFILE</span></div>' +
            '<div class="profile-summary"><div class="profile-avatar">' + photoMarkup(draft.photo, true) + '</div><div class="profile-identity"><h2>' + esc(draft.name || user.name || 'Your profile') + '</h2><p>' + esc(draft.role || 'Guidance Office') + '</p></div></div>' +
            '<div class="profile-content"><div class="profile-intro"><div><h3>Make it yours</h3><p>Choose an animal or upload your own photo, then add a cover.</p><p>Your name, role, picture and cover are visible to other signed-in users. Notes stay private in the app.</p></div><span class="profile-private">Your account</span></div>' +
            '<fieldset class="profile-fields"' + (busy ? ' disabled' : '') + '><legend class="sr-only">Edit profile</legend>' +
            '<div class="profile-layout"><div class="profile-block"><div class="profile-block-head"><h4>Profile picture</h4><span>Choose an animal</span></div><div class="profile-choices">' + choices + '</div>' +
            '<div class="profile-actions"><button type="button" class="profile-secondary" id="profilePhotoUpload">Upload photo</button><input id="profilePhotoInput" type="file" accept="image/jpeg,image/png,image/webp" hidden><button type="button" class="profile-link" id="profileClearPhoto">Remove picture</button></div></div>' +
            '<div class="profile-block"><div class="profile-block-head"><h4>Cover photo</h4><span>JPG, PNG or WebP · up to 8 MB</span></div><div class="profile-cover-mini">' + (cover ? '<img src="' + esc(cover) + '" alt="Current cover photo">' : '<span>Add a photo for your cover</span>') + '</div><div class="profile-actions"><button type="button" class="profile-secondary" id="profileCoverUpload">Upload cover</button><input id="profileCoverInput" type="file" accept="image/jpeg,image/png,image/webp" hidden><button type="button" class="profile-link" id="profileClearCover">Remove cover</button></div></div></div>' +
            '<div class="profile-details"><h4>Personal details</h4><div class="profile-detail-grid"><label>Display name<input type="text" id="profileName" maxlength="120" value="' + esc(draft.name) + '" placeholder="Your name"></label><label>Role / title<input type="text" id="profileRole" maxlength="120" value="' + esc(draft.role) + '" placeholder="e.g. Guidance Designate"></label></div><label>Notes<textarea id="profileNotes" maxlength="4000" rows="4" placeholder="Notes and reminders">' + esc(draft.notes) + '</textarea></label></div>' +
            '<div class="profile-footer"><button type="button" class="profile-primary" id="profileSave">Save profile</button><span class="profile-status" role="status">' + esc(notice) + '</span></div></fieldset>' +
            (busy ? '<p class="profile-busy" role="status">' + (saving ? 'Saving your profile…' : 'Preparing your image…') + '</p>' : '') + '</div></section>';
        bindTabs();
        if (busy) return;
        host.querySelectorAll('[data-animal]').forEach(function (btn) { btn.onclick = function () { draft.photo = 'animal:' + btn.getAttribute('data-animal'); notice = 'Unsaved changes'; render(); }; });
        [['profileName','name'], ['profileRole','role'], ['profileNotes','notes']].forEach(function (pair) { document.getElementById(pair[0]).oninput = function (e) { draft[pair[1]] = e.target.value; notice = 'Unsaved changes'; var status = host.querySelector('.profile-status'); if (status) status.textContent = notice; }; });
        document.getElementById('profileClearPhoto').onclick = function () { draft.photo = ''; notice = 'Unsaved changes'; render(); };
        document.getElementById('profileClearCover').onclick = function () { draft.cover = ''; notice = 'Unsaved changes'; render(); };
        function bindFile(id, key, max) { document.getElementById(id).onchange = function (event) {
            var file = event.target.files && event.target.files[0]; if (!file) return;
            var request = generation; processing = true; notice = ''; render();
            compress(file, max).then(function (data) { if (request !== generation) return; processing = false; draft[key] = data; notice = 'Unsaved changes'; redraw(); })
                .catch(function (e) { if (request !== generation) return; processing = false; notice = e.message || 'Could not process image.'; redraw(); });
        }; }
        bindFile('profilePhotoInput', 'photo', 360); bindFile('profileCoverInput', 'cover', 900);
        document.getElementById('profilePhotoUpload').onclick = function () { document.getElementById('profilePhotoInput').click(); };
        document.getElementById('profileCoverUpload').onclick = function () { document.getElementById('profileCoverInput').click(); };
        document.getElementById('profileSave').onclick = function () {
            var request = generation, submitted = Object.assign({}, draft); saving = true; notice = ''; render();
            SMC.api.saveProfile(submitted).then(function (res) {
                if (request !== generation) return;
                if (!res || !res.profile || !Object.prototype.hasOwnProperty.call(res.profile, 'cover') || res.profile.cover !== submitted.cover) throw new Error('The server did not confirm the cover. Update and redeploy the backend, then try again.');
                draft = { name: res.profile.name || '', role: res.profile.role || '', notes: res.profile.notes || '', photo: res.profile.photo || '', cover: res.profile.cover || '' };
                saving = false; notice = 'Saved to your account'; updateNav(draft.photo); redraw();
            }).catch(function (e) { if (request !== generation) return; saving = false; notice = (e && e.message) || 'Could not save. Please try again.'; redraw(); });
        };
    }
    return {
        render: render,
        setUser: function (u) { generation++; user = u || null; draft = null; loading = false; saving = false; processing = false; error = ''; notice = ''; profileTab = 'mine'; people = null; peopleLoading = false; peopleError = ''; updateNav(''); if (user) fetchProfile(); else { var host = document.getElementById('profileView'); if (host) host.innerHTML = ''; } }
    };
})();
