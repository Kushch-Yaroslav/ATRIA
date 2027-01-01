// AURVETRA. Exercise the two native page tables without allocating model weights.
#include "glimmer_kv_pool.hpp"
#include "strata/core/shared_kv_plan.hpp"

#include <array>
#include <cassert>
#include <iostream>
#include <random>
#include <string>

#ifdef NDEBUG
#error "Run with assertions enabled"
#endif

int main() {
    constexpr int pages = 128;
    constexpr int cycles = 100000;
    strata::glimmer::SharedKvPageCore muse;
    strata::core::SharedKvPageCore qwen;
    muse.init(pages, 4, pages, 64);
    qwen.init(pages, 4);
    std::array<std::array<int32_t, pages>, 4> table;
    for (auto& lane : table) lane.fill(-1);
    std::array<int64_t, 4> active{};
    std::mt19937 rng(247);
    for (int i = 1; i <= cycles; ++i) {
        std::string err;
        int64_t shared = 0;
        int n = 2 + rng() % 72;
        assert(muse.prepare_write(0, 0, n * 64 - 1).ok);
        assert(qwen.prepare_write(table[0].data(), pages, active[0], 0, n * 4 - 1, err).ok);
        for (int s = 1; s < 4; ++s) {
            assert(muse.share_prefix(0, s, n * 64 - 1, shared, err) && shared == n);
            assert(qwen.share_prefix(table[0].data(), pages, table[s].data(), pages,
                                     active[s], n * 4 - 1, shared, err) && shared == n);
            int extra = rng() % 12;
            assert(muse.prepare_write(s, n * 64 - 1, 1 + extra * 64).ok);
            assert(qwen.prepare_write(table[s].data(), pages, active[s], n * 4 - 1,
                                      1 + extra * 4, err).ok);
            assert(muse.slot_pt(s)[0] == muse.slot_pt(0)[0]);
            assert(table[s][0] == table[0][0]);
            for (int other = 0; other < s; ++other) {
                assert(muse.slot_pt(s)[n - 1] != muse.slot_pt(other)[n - 1]);
                assert(table[s][n - 1] != table[other][n - 1]);
            }
        }
        const auto used = muse.used_pages;
        assert(used == qwen.used_pages);
        const auto before = muse.page_tables;
        const auto before_q = table;
        assert(!muse.prepare_write(0, 0, pages * 64).ok);
        assert(!qwen.prepare_write(table[0].data(), pages, active[0], 0, pages * 4, err).ok);
        assert(used == muse.used_pages && used == qwen.used_pages);
        assert(muse.page_tables == before && table == before_q);
        const int offset = rng() % 4;
        for (int k = 0; k < 4; ++k) {
            int s = (k + offset) % 4;
            muse.release_from(s, 0, i);
            qwen.release_from(table[s].data(), active[s], 0);
        }
        muse.complete_release(i - 1);
        assert(muse.used_pages == used && muse.pending_release_pages == used);
        muse.complete_release(i);
        assert(muse.used_pages == 0 && qwen.used_pages == 0);
        assert(muse.free_list.size() == pages && qwen.free_list.size() == pages);
    }
    std::cout << cycles << " cycles, pages allocated and returned per pool: " << muse.alloc_ops << '\n';
    assert(muse.alloc_ops == muse.free_ops && muse.alloc_ops == qwen.alloc_ops);
}
